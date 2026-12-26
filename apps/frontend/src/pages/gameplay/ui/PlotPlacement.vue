<script setup lang="ts">
import {
    type PlotBlueprint,
    type PlotFeedback,
    type PlotPlacement,
    plotText,
    type Vector2,
    type WorldLocation,
} from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { RatataGame } from '@/game/runtime/ratataGame'
import { gameLocale, tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'
import { UiButton, UiFrame, UiKeyHint } from '@/shared/ui/common'

import { useDialogEscape } from '../model/useDialogEscape'

const props = defineProps<{
    game: { planting: Pick<RatataGame['planting'], 'set' | 'previewPlot'> }
    location: WorldLocation
    playerPosition: Vector2
    plan: PlotBlueprint
    target?: string
    feedback?: PlotFeedback
}>()
const emit = defineEmits<{ back: []; close: []; command: [command: PlotPlacement] }>()
const panel = ref<HTMLElement>()
const tile = props.location.map
const locationId = props.location.id
function anchor(point: Vector2) {
    return {
        x: Math.floor(point.x / tile.tileWidth) - Math.floor(props.plan.width / 2),
        y: Math.floor(point.y / tile.tileHeight) - props.plan.height,
    }
}
const pos = ref(anchor(props.playerPosition))
const pending = ref<PlotPlacement>()
const result = ref<PlotFeedback>()
const timedOut = ref(false)
const placing = computed(() => pending.value?.type === 'plot_place')
let timer: ReturnType<typeof setTimeout> | undefined
function project() {
    const { x, y } = pos.value
    props.game.planting.previewPlot({
        x,
        y,
        blueprint: props.plan,
        valid: result.value?.ok === true,
        blocked: result.value?.blocked?.map((cell) => ({ x: x + cell.x, y: y + cell.y })),
    })
}
function dispatch(type: PlotPlacement['type']) {
    clearTimeout(timer)
    timedOut.value = false
    const command: PlotPlacement = {
        ...pos.value,
        type,
        requestId: (type === 'plot_preview' ? 'preview-' : '') + createRandomId(),
        blueprint: props.plan,
        locationId,
        ...(props.target && { targetId: props.target }),
    }
    pending.value = command
    emit('command', command)
    timer = setTimeout(() => {
        timedOut.value = true
    }, 3500)
}
function choose(next: Vector2) {
    if (placing.value || (next.x === pos.value.x && next.y === pos.value.y)) return
    pos.value = next
    request()
}
function point(value: Vector2) {
    const next = anchor(value)
    if (next.x === pos.value.x && next.y === pos.value.y && result.value?.ok) confirm()
    else choose(next)
}
function request() {
    pending.value = undefined
    result.value = undefined
    timedOut.value = false
    project()
    clearTimeout(timer)
    timer = setTimeout(() => dispatch('plot_preview'), 170)
}
function confirm() {
    if (!placing.value && result.value?.ok) dispatch('plot_place')
}
function retry() {
    if (placing.value && pending.value) {
        timedOut.value = false
        emit('command', pending.value)
        timer = setTimeout(() => {
            timedOut.value = true
        }, 3500)
    } else request()
}
watch(
    () => props.feedback,
    (feedback) => {
        if (!feedback || feedback.requestId !== pending.value?.requestId) return
        clearTimeout(timer)
        timedOut.value = false
        if (placing.value && feedback.ok) return emit('close')
        pending.value = undefined
        result.value = feedback
        project()
    }
)
function back() {
    if (!placing.value || timedOut.value) emit('back')
}
useDialogEscape(panel, back)
function key(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    if (
        event.target instanceof Element &&
        event.target.closest('button') &&
        ['Enter', 'Space'].includes(event.code)
    )
        return
    const offsets: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
    }
    const step = offsets[event.code]
    if (!step && !['KeyF', 'Enter', 'Space'].includes(event.code)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (step) choose({ x: pos.value.x + step[0], y: pos.value.y + step[1] })
    else if (!event.repeat) confirm()
}
onMounted(() => {
    panel.value?.focus()
    props.game.planting.set(point, (value) => choose(anchor(value)))
    window.addEventListener('keydown', key, true)
    request()
})
onBeforeUnmount(() => {
    clearTimeout(timer)
    window.removeEventListener('keydown', key, true)
    props.game.planting.set()
    props.game.planting.previewPlot(undefined)
})
</script>
<template>
    <section
        ref="panel"
        class="plot-placement game-frame-host"
        role="dialog"
        tabindex="-1"
        data-world-pointer-owner
        :aria-label="tGame('game.construction.pick')"
    >
        <UiFrame variant="panel" />
        <strong>{{ plan.name }} · {{ pos.x }}, {{ pos.y }}</strong>
        <small>
            <UiKeyHint :text="tGame('game.construction.choose')" :keys="['Arrows', 'F']" />
        </small>
        <p role="status" :class="{ invalid: result && !result.ok }">
            {{
                placing
                    ? tGame('game.construction.waiting')
                    : result
                      ? plotText(result.message, gameLocale)
                      : tGame('game.construction.checking')
            }}
        </p>
        <div>
            <UiButton v-if="timedOut" size="small" @click="retry">{{
                tGame('game.construction.retry')
            }}</UiButton>
            <UiButton
                v-else
                size="small"
                variant="primary"
                :disabled="!result?.ok || placing"
                @click="confirm"
            >
                <UiKeyHint
                    :text="tGame(target ? 'game.construction.offer' : 'game.construction.place')"
                    :keys="['F']"
                />
            </UiButton>
            <UiButton size="small" :disabled="placing && !timedOut" @click="back">{{
                tGame('game.construction.back')
            }}</UiButton>
        </div>
    </section>
</template>
<style scoped>
.plot-placement {
    position: absolute;
    inset: auto 0 var(--game-hotbar-top, 82px);
    z-index: 55;
    box-sizing: border-box;
    width: min(440px, calc(100% - 16px));
    margin-inline: auto;
    padding: 12px 16px;
    color: var(--ui-dark-panel-text);
    font: 13px/1.4 system-ui;
    pointer-events: auto;
}
small {
    display: block;
}
p {
    margin: 4px 0 8px;
    color: var(--ui-dark-panel-positive);
}
.invalid {
    color: var(--ui-dark-panel-warning);
}
div {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
</style>
