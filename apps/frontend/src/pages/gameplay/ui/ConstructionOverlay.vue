<script setup lang="ts">
import './automationControls.css'

import {
    type CharacterSnapshot,
    type PlotBlueprint,
    type PlotCommand,
    type PlotFeedback,
    type PlotSnapshot,
    WORLD_OBJECT_INTERACTION_RANGE,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import type { RatataGame } from '@/game/runtime/ratataGame'
import { focusWorldInput } from '@/game/ui/keyboardOwnership'
import { tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'
import { UiButton } from '@/shared/ui/common'

import { estimate } from '../model/plotEditor'
import { worldHudButtonAttrs } from '../model/uiKeyboard'
import AutomationWindow from './AutomationWindow.vue'
import PlotEditor from './PlotEditor.vue'
import PlotGrid from './PlotGrid.vue'
import PlotPlacement from './PlotPlacement.vue'
import PlotSite from './PlotSite.vue'

type View = 'editor' | 'site' | 'placement' | 'offer'
const props = defineProps<{
    game: Pick<RatataGame, 'releaseUiControls' | 'cancelChat' | 'isInteractionVisible'> & {
        planting: Pick<RatataGame['planting'], 'set' | 'previewPlot'>
    }
    snapshot: WorldSnapshot
    player: CharacterSnapshot
    characters: CharacterSnapshot[]
    blocked?: boolean
}>()
const emit = defineEmits<{ command: [message: PlotCommand]; open: [] }>()
const view = ref<View>()
const selected = ref<string>()
const revision = ref<number>()
const client = ref<string>()
const draft = ref<PlotBlueprint>()
const pending = ref<PlotCommand>()
const feedback = ref<PlotFeedback>()
const construction = computed(() => props.snapshot.construction)
const proposal = computed(() => construction.value?.proposal)
const workingSite = computed(() =>
    props.snapshot.plots?.find(({ id }) => id === construction.value?.working)
)
function stopWorking(plot: PlotSnapshot) {
    submit({
        type: 'plot_stop',
        requestId: createRandomId(),
        plotId: plot.id,
        revision: plot.revision,
    })
}
const site = computed(() => props.snapshot.plots?.find(({ id }) => id === selected.value))
const clients = computed(() =>
    props.characters.filter(
        (actor) =>
            actor.alive &&
            actor.id !== props.player.id &&
            actor.connected &&
            actor.controllerKind === 'network_player' &&
            Math.hypot(
                actor.position.x - props.player.position.x,
                actor.position.y - props.player.position.y
            ) <= WORLD_OBJECT_INTERACTION_RANGE &&
            props.game.isInteractionVisible(
                actor.position,
                undefined,
                WORLD_OBJECT_INTERACTION_RANGE
            )
    )
)
const active = computed(() => Boolean(view.value))
let timer: ReturnType<typeof setTimeout> | undefined
function reset() {
    clearTimeout(timer)
    view.value = undefined
    feedback.value = undefined
    pending.value = undefined
    selected.value = undefined
    client.value = undefined
    revision.value = undefined
}
function close() {
    reset()
    void nextTick(() => focusWorldInput())
}
function show(next: View) {
    props.game.cancelChat()
    props.game.releaseUiControls()
    emit('open')
    view.value = next
}
function reachable(plot: PlotSnapshot) {
    const { x, y } = plot.marker
    const range = WORLD_OBJECT_INTERACTION_RANGE
    return (
        Math.hypot(x - props.player.position.x, y - props.player.position.y) <= range &&
        props.game.isInteractionVisible(plot.marker, undefined, range)
    )
}
function open(id?: string) {
    reset()
    if (id) {
        selected.value = id
        if (!site.value || !reachable(site.value)) return close()
        show('site')
    } else show('editor')
}
function useMarker(marker: PlotSnapshot) {
    const plot = props.snapshot.plots?.find(({ id }) => id === marker.id)
    if (!plot || plot.locationId !== props.snapshot.location?.id || !reachable(plot)) return
    const stopping = construction.value?.working === plot.id
    if (!stopping && !plot.canWork) return open(plot.id)
    emit('command', {
        type: stopping ? 'plot_stop' : 'plot_work',
        requestId: createRandomId(),
        plotId: plot.id,
        revision: plot.revision,
    })
}
defineExpose({ active, open, useMarker })
function submit(command: PlotCommand) {
    if (pending.value) return
    feedback.value = undefined
    pending.value = command
    timer = setTimeout(() => {
        pending.value = undefined
    }, 5000)
    emit('command', command)
}
function revise() {
    if (!site.value?.canEdit) return
    draft.value = site.value.blueprint
    revision.value = site.value.revision
    feedback.value = undefined
    view.value = 'editor'
}
function selectPlan(blueprint: PlotBlueprint, target?: string) {
    draft.value = blueprint
    if (selected.value && revision.value !== undefined) {
        submit({
            type: 'plot_revise',
            plotId: selected.value,
            revision: revision.value,
            requestId: createRandomId(),
            blueprint,
        })
        return
    }
    client.value = target
    view.value = 'placement'
}
function answer(accept: boolean) {
    if (!proposal.value) return
    submit({
        type: 'plot_answer',
        proposalId: proposal.value.id,
        accept,
        requestId: createRandomId(),
    })
}
watch(
    () => construction.value?.feedback,
    (result) => {
        const request = pending.value
        if (!request || !result || result.requestId !== request.requestId) return
        clearTimeout(timer)
        pending.value = undefined
        feedback.value = result
        if (!result.ok) return
        if (request.type === 'plot_revise') view.value = 'site'
        else if (!['plot_supply', 'plot_refund'].includes(request.type)) close()
    }
)
watch(
    [proposal, () => props.blocked, view],
    ([offer, blocked, current]) => {
        if (current === 'offer' && !offer) close()
        if (offer && !blocked && !current) show('offer')
    },
    { immediate: true }
)
watch([site, () => props.player.position], () => {
    if (selected.value && (!site.value || !reachable(site.value))) close()
})
watch(
    [() => props.snapshot.location?.id, () => props.player.id, () => props.snapshot.serverEpoch],
    () => {
        draft.value = undefined
        close()
    }
)
onBeforeUnmount(() => clearTimeout(timer))
</script>
<template>
    <PlotEditor
        v-if="view === 'editor' && construction"
        :initial="draft"
        :planner-level="construction.plannerLevel"
        :clients="clients"
        :target="client"
        :revision="revision !== undefined"
        :stale="revision !== undefined && (revision !== site?.revision || !site?.canEdit)"
        :feedback="feedback"
        :pending="!!pending"
        @close="close"
        @submit="selectPlan"
    />
    <PlotPlacement
        v-else-if="view === 'placement' && draft && snapshot.location"
        :game="game"
        :plan="draft"
        :target="client"
        :feedback="construction?.feedback"
        :player-position="player.position"
        :location="snapshot.location"
        @close="close"
        @back="view = 'editor'"
        @command="emit('command', $event)"
    />
    <PlotSite
        v-else-if="view === 'site' && site"
        :plot="site"
        :working="construction?.working === site.id"
        :player="player"
        :pending="!!pending"
        :feedback="feedback?.message"
        @close="close"
        @revise="revise"
        @command="submit"
    />
    <AutomationWindow
        v-else-if="view === 'offer' && proposal"
        :key="proposal.id"
        :title="tGame('game.construction.request')"
        @close="answer(false)"
    >
        <p>
            {{
                tGame('game.construction.proposed', {
                    name: proposal.plannerName,
                    x: proposal.x,
                    y: proposal.y,
                })
            }}
        </p>
        <strong
            >{{ proposal.blueprint.name }} · {{ proposal.blueprint.width }}×{{
                proposal.blueprint.height
            }}</strong
        >
        <PlotGrid :plan="proposal.blueprint" />
        <p>{{ estimate(proposal.blueprint) }}</p>
        <p>
            {{
                tGame('game.construction.expires', {
                    seconds: Math.max(
                        0,
                        Math.ceil((proposal.expiresAt - snapshot.serverTime) / 1000)
                    ),
                })
            }}
        </p>
        <div class="automation-row">
            <UiButton
                variant="primary"
                :disabled="!!pending || proposal.expiresAt <= snapshot.serverTime"
                @click="answer(true)"
                >{{ tGame('game.construction.accept') }}</UiButton
            >
            <UiButton :disabled="!!pending" @click="answer(false)">{{
                tGame('game.construction.decline')
            }}</UiButton>
        </div>
    </AutomationWindow>
    <UiButton
        v-else-if="workingSite && !blocked && !view"
        v-bind="worldHudButtonAttrs"
        size="small"
        class="stop-construction"
        :disabled="!!pending"
        @click="stopWorking(workingSite)"
        >{{ tGame('game.construction.stop') }}</UiButton
    >
</template>
<style scoped>
.stop-construction {
    position: absolute;
    bottom: calc(var(--game-hotbar-top, 82px) + 35px);
    inset-inline-start: 50%;
    transform: translateX(-50%);
    z-index: 30;
    pointer-events: auto;
}
</style>
