<script setup lang="ts">
import './automationControls.css'

import {
    type CharacterSnapshot,
    plotAreas,
    type PlotBlueprint,
    plotCatalog,
    plotError,
    type PlotFeedback,
    plotText,
    type Vector2,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { gameLocale, tGame } from '@/shared/lib/i18n'
import { UiButton, UiInput, UiKeyHint, UiSelect } from '@/shared/ui/common'

import {
    estimate,
    hut,
    paint,
    pieceAt,
    pieceLabel,
    planLevel,
    type Tool,
    tools,
} from '../model/plotEditor'
import AutomationWindow from './AutomationWindow.vue'
import PlotDimensions from './PlotDimensions.vue'
import PlotGrid from './PlotGrid.vue'
import PlotLibrary from './PlotLibrary.vue'

const props = defineProps<{
    initial?: PlotBlueprint
    plannerLevel: number
    clients?: CharacterSnapshot[]
    target?: string
    revision?: boolean
    stale?: boolean
    feedback?: PlotFeedback
    pending?: boolean
}>()
const emit = defineEmits<{ close: []; submit: [plan: PlotBlueprint, target?: string] }>()
const plan = ref<PlotBlueprint>(props.initial ?? hut())
const history = ref<PlotBlueprint[]>([])
const tool = ref<Tool>('chest')
const roof = ref(false)
const sign = ref('')
const target = ref(props.target ?? '')
const moving = ref<string>()
const hint = ref('')
const error = computed(() => plotError(plan.value))
const level = computed(() => planLevel(plan.value))
const unavailable = computed(
    () => target.value && !props.clients?.some(({ id }) => id === target.value)
)
const valid = computed(
    () =>
        !props.pending &&
        !props.stale &&
        !error.value &&
        !unavailable.value &&
        (props.revision || level.value <= props.plannerLevel)
)
function edit(next: PlotBlueprint) {
    if (next === plan.value) return
    history.value = [...history.value.slice(-49), plan.value]
    plan.value = next
    hint.value = ''
    moving.value = undefined
    roof.value = false
}
function undo() {
    plan.value = history.value.pop() ?? plan.value
    moving.value = undefined
    hint.value = ''
    roof.value = false
}
function click(point: Vector2) {
    const previous = pieceAt(plan.value, point)
    if (props.revision && [tool.value, previous?.kind].includes('window')) {
        hint.value = tGame('game.construction.fixed')
        return
    }
    if (tool.value === 'sign' && !sign.value.trim()) {
        hint.value = tGame('game.construction.enterSign')
        return
    }
    if (tool.value === 'move' && !moving.value) {
        moving.value = previous?.id
        hint.value = moving.value ? tGame('game.construction.chooseSecond') : ''
        return
    }
    const next = paint(plan.value, point, tool.value, sign.value, moving.value)
    if (next === plan.value && tool.value !== 'erase')
        hint.value = tGame('game.construction.noRoom')
    else edit(next)
}
watch(tool, () => {
    moving.value = undefined
    hint.value = ''
    roof.value = false
})
function submit() {
    if (valid.value) emit('submit', plan.value, target.value || undefined)
}
</script>
<template>
    <AutomationWindow
        class="plot-editor"
        :title="tGame(revision ? 'game.construction.revise' : 'game.construction.plans')"
        @close="emit('close')"
    >
        <div class="automation-form plan-form">
            <div class="automation-list">
                <div class="automation-row">
                    <strong>{{ tGame('game.construction.dimensions') }}</strong>
                    <span class="automation-muted">{{
                        tGame('game.construction.area', {
                            count: plan.width * plan.height,
                            limit: plotAreas[plannerLevel] ?? 0,
                        })
                    }}</span>
                </div>
                <PlotDimensions :plan="plan" :fixed="revision" @update="edit" />
                <label v-if="!revision && (clients?.length || target)">
                    {{ tGame('game.construction.order') }}
                    <UiSelect :border-width="4" v-model="target">
                        <option value="">{{ tGame('game.construction.own') }}</option>
                        <option v-for="client in clients" :key="client.id" :value="client.id">
                            {{ client.nickname }}
                        </option>
                    </UiSelect>
                </label>
                <PlotLibrary v-if="!revision" :plan="plan" :valid="!error" @load="edit" />
            </div>
            <div class="automation-list drawing">
                <div class="automation-row">
                    <label class="picker"
                        >{{ tGame('game.construction.tool') }}
                        <UiSelect :border-width="4" v-model="tool">
                            <option v-for="key in tools" :key="key" :value="key">
                                {{ pieceLabel(key) }} · {{ plotCatalog[key].width }}×{{
                                    plotCatalog[key].height
                                }}
                                ·
                                {{
                                    tGame('game.construction.level', {
                                        level: plotCatalog[key].level,
                                    })
                                }}
                            </option>
                            <option value="erase">{{ tGame('game.construction.remove') }}</option>
                            <option value="move">{{ tGame('game.construction.move') }}</option>
                        </UiSelect>
                    </label>
                    <UiButton
                        size="small"
                        :selected="tool === 'erase'"
                        :aria-pressed="tool === 'erase'"
                        @click="tool = 'erase'"
                        >{{ tGame('game.construction.remove') }}</UiButton
                    >
                    <UiButton size="small" :disabled="!history.length" @click="undo">{{
                        tGame('game.construction.undo')
                    }}</UiButton>
                </div>
                <label v-if="tool === 'sign'"
                    >{{ tGame('game.construction.note')
                    }}<UiInput :border-width="4" v-model="sign" maxlength="100"
                /></label>
                <PlotGrid
                    :plan="plan"
                    :roof="roof"
                    :editable="!roof"
                    :moving="moving"
                    @paint="click"
                />
                <div class="automation-row">
                    <label v-if="plan.house" class="automation-checkbox"
                        ><UiInput v-model="roof" type="checkbox" />{{
                            tGame('game.construction.roof')
                        }}</label
                    >
                    <small class="automation-muted">
                        <UiKeyHint
                            :text="tGame('game.construction.toolHint')"
                            :keys="['Arrows', 'F']"
                        />
                    </small>
                </div>
                <p aria-live="polite" class="automation-error">{{ hint }}</p>
            </div>
        </div>
        <div class="automation-form summary">
            <p>
                <strong>{{ tGame('game.construction.estimate') }}</strong> ·
                {{ estimate(plan) || '—' }}
            </p>
            <p v-if="stale" class="automation-error">{{ tGame('game.construction.stale') }}</p>
            <p v-else-if="error" class="automation-error">{{ plotText(error, gameLocale) }}</p>
            <p v-else-if="!revision && level > plannerLevel" class="automation-error">
                {{ tGame('game.construction.disabled', { level }) }}
            </p>
            <p v-else-if="feedback" role="status">{{ plotText(feedback.message, gameLocale) }}</p>
            <UiButton variant="primary" :disabled="!valid" @click="submit">{{
                tGame(revision ? 'game.construction.apply' : 'game.construction.pick')
            }}</UiButton>
        </div>
    </AutomationWindow>
</template>
<style scoped>
.plot-editor {
    inset: 4dvh 0 auto;
    width: min(940px, calc(100% - 16px));
    margin-inline: auto;
    --dark-window-max-block-size: 92dvh;
}
.plan-form {
    grid-template-columns: minmax(220px, 0.76fr) minmax(0, 1.24fr);
    align-items: start;
    gap: 18px;
}
.picker {
    flex: 1 1 150px;
}
.drawing .automation-row {
    align-items: end;
}
.summary {
    border-top: 1px solid var(--ui-dark-panel-border);
    padding-top: 10px;
}
.drawing p:empty {
    display: none;
}
@media (max-width: 680px) {
    .plan-form {
        grid-template-columns: 100%;
        gap: 10px;
    }
}
</style>
