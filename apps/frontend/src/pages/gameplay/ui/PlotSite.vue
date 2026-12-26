<script setup lang="ts">
import './automationControls.css'

import {
    type CharacterSnapshot,
    compilePlot,
    type PlotCommand,
    plotCost,
    type PlotFeedback,
    plotFeedbackText,
    plotMaterials,
    type PlotSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { gameLocale, itemName, tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'
import { UiButton, UiKeyHint } from '@/shared/ui/common'

import AutomationWindow from './AutomationWindow.vue'
import PlotGrid from './PlotGrid.vue'

const props = defineProps<{
    plot: PlotSnapshot
    player: CharacterSnapshot
    working: boolean
    feedback?: PlotFeedback
    pending?: boolean
}>()
const emit = defineEmits<{ close: []; revise: []; command: [command: PlotCommand] }>()
const cancelling = ref(false)
const pieces = computed(() => compilePlot(props.plot.blueprint))
const materials = computed(() =>
    plotMaterials
        .map((id) => ({
            id,
            stock: props.plot.stock[id] ?? 0,
            remaining: props.plot.remaining[id] ?? 0,
            bag: props.player.inventory
                .filter((item) => item.itemId === id)
                .reduce((sum, item) => sum + (item.quantity ?? 1), 0),
        }))
        .filter((row) => row.stock || row.remaining)
)
const canRefund = computed(() => {
    const installed = new Set(props.plot.built.map((piece) => piece.id))
    const needed = plotCost(pieces.value.filter((piece) => !installed.has(piece.id)))
    return materials.value.some(
        ({ stock, id }) => stock > (props.plot.paused ? 0 : (needed[id] ?? 0))
    )
})
const canSupply = computed(() => materials.value.some((row) => row.remaining && row.bag))
function send(type: 'plot_work' | 'plot_supply' | 'plot_stop' | 'plot_cancel' | 'plot_refund') {
    emit('command', {
        type,
        plotId: props.plot.id,
        revision: props.plot.revision,
        requestId: createRandomId(),
    })
    cancelling.value = false
}
watch(
    () => props.plot.revision,
    () => {
        cancelling.value = false
    }
)
</script>
<template>
    <AutomationWindow :title="plot.blueprint.name" @close="emit('close')">
        <div class="automation-form">
            <div class="site-info">
                <PlotGrid :plan="plot.blueprint" />
                <div class="automation-list">
                    <strong>{{
                        tGame(
                            plot.complete
                                ? 'game.construction.complete'
                                : plot.paused
                                  ? 'game.construction.paused'
                                  : 'game.construction.site'
                        )
                    }}</strong>
                    <span>{{
                        tGame('game.construction.parts', {
                            built: plot.built.length,
                            total: pieces.length,
                        })
                    }}</span>
                    <small>{{
                        tGame('game.construction.builderName', { name: plot.plannerName })
                    }}</small>
                    <small>{{ tGame('game.construction.plotId', { id: plot.id }) }}</small>
                </div>
            </div>
            <table v-if="materials.length">
                <thead>
                    <tr>
                        <th>{{ tGame('game.construction.material') }}</th>
                        <th>{{ tGame('game.construction.stock') }}</th>
                        <th>{{ tGame('game.construction.missing') }}</th>
                        <th>{{ tGame('game.construction.bag') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="row in materials" :key="row.id">
                        <th scope="row">{{ itemName(row.id) }}</th>
                        <td>{{ row.stock }}</td>
                        <td>{{ row.remaining }}</td>
                        <td>{{ row.bag }}</td>
                    </tr>
                </tbody>
            </table>
            <p v-if="!plot.complete && !plot.paused" class="automation-muted">
                <UiKeyHint :text="tGame('game.construction.siteHint')" :keys="['F']" />
            </p>
            <p v-if="feedback" role="status">
                {{ plotFeedbackText(feedback, gameLocale, itemName) }}
            </p>
            <div class="automation-row">
                <UiButton
                    v-if="!plot.complete && !plot.paused"
                    size="small"
                    :disabled="pending || !canSupply"
                    @click="send('plot_supply')"
                    >{{ tGame('game.construction.supply') }}</UiButton
                >
                <UiButton
                    v-if="working"
                    size="small"
                    :disabled="pending"
                    @click="send('plot_stop')"
                    >{{ tGame('game.construction.stop') }}</UiButton
                >
                <UiButton
                    v-else-if="!plot.complete && !plot.paused"
                    size="small"
                    variant="primary"
                    :disabled="pending"
                    @click="send('plot_work')"
                    >{{ tGame('game.construction.work') }}</UiButton
                >
                <template v-if="plot.canEdit">
                    <UiButton size="small" :disabled="pending" @click="emit('revise')">{{
                        tGame('game.construction.revise')
                    }}</UiButton>
                    <UiButton
                        v-if="canRefund"
                        size="small"
                        :disabled="pending"
                        @click="send('plot_refund')"
                        >{{ tGame('game.construction.refund') }}</UiButton
                    >
                    <UiButton
                        v-if="!plot.complete && !plot.paused"
                        size="small"
                        variant="danger"
                        :disabled="pending"
                        @click="cancelling ? send('plot_cancel') : (cancelling = true)"
                        >{{
                            tGame(
                                cancelling
                                    ? 'game.construction.confirm'
                                    : 'game.construction.cancel'
                            )
                        }}</UiButton
                    >
                </template>
            </div>
        </div>
    </AutomationWindow>
</template>
<style scoped>
.site-info {
    display: grid;
    align-items: center;
    grid-template-columns: minmax(0, 35%) minmax(0, 1fr);
    gap: 14px;
    overflow-wrap: anywhere;
}
table {
    border-collapse: collapse;
    font-size: 12px;
    text-align: center;
}
th,
td {
    padding: 5px 3px;
    border-bottom: 1px solid var(--ui-dark-panel-border);
}
th:first-child {
    text-align: start;
}
</style>
