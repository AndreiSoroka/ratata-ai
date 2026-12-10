<script setup lang="ts">
import { compilePlot, type PlotBlueprint, plotCells, type Vector2 } from '@my-game-ratata/contracts'
import { computed, nextTick, ref, watch } from 'vue'

import { drawPlotPreview } from '@/game/runtime/plotPreview'
import { tGame } from '@/shared/lib/i18n'

import { pieceLabel } from '../model/plotEditor'

const props = defineProps<{
    plan: PlotBlueprint
    roof?: boolean
    editable?: boolean
    moving?: string
}>()
const emit = defineEmits<{ paint: [cell: Vector2] }>()
const canvas = ref<HTMLCanvasElement>()
const grid = ref<HTMLElement>()
const cursor = ref(0)
const cells = computed(() => {
    const { width, height } = props.plan
    const byCell = new Map<number, { name: string; selected: boolean }>()
    for (const piece of compilePlot(props.plan)) {
        if (piece.kind === 'roof' || piece.kind === 'foundation') continue
        for (const { x, y } of plotCells(piece)) {
            byCell.set(y * width + x, {
                name: pieceLabel(piece.kind),
                selected: piece.id === props.moving,
            })
        }
    }
    return Array.from({ length: width * height }, (_, index) => {
        const x = index % width,
            y = Math.floor(index / width)
        const piece = byCell.get(index)
        return {
            x,
            y,
            selected: piece?.selected,
            fallback: piece?.name.slice(0, 1),
            label: tGame('game.construction.cell', {
                x: x + 1,
                y: y + 1,
                name: piece?.name ?? tGame('game.construction.empty'),
            }),
        }
    })
})
const artState = ref<'loading' | 'ready' | 'failed'>('loading')
watch(
    [canvas, () => props.plan, () => props.roof],
    async ([target, plan, roof], _, cleanup) => {
        if (!target) return
        let active = true
        cleanup(() => {
            active = false
        })
        artState.value = 'loading'
        try {
            await drawPlotPreview(target, plan, roof)
            if (active) artState.value = 'ready'
        } catch {
            if (active) artState.value = 'failed'
        }
    },
    { immediate: true }
)
watch(cells, (list) => {
    cursor.value = Math.min(cursor.value, list.length - 1)
})
function paint(index: number) {
    const cell = cells.value[index]
    if (!cell || !props.editable) return
    cursor.value = index
    emit('paint', { x: cell.x, y: cell.y })
}
function move(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const { width, height } = props.plan
    const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
    }
    const step = arrows[event.code]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    const { x, y } = cells.value[cursor.value]!
    const col = Math.max(0, Math.min(width - 1, x + step[0]))
    const row = Math.max(0, Math.min(height - 1, y + step[1]))
    cursor.value = row * width + col
    void nextTick(() => grid.value?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
}
</script>
<template>
    <div class="plot-grid-scroll">
        <div class="plot-grid" :style="{ '--cols': plan.width, '--rows': plan.height }">
            <canvas
                ref="canvas"
                :data-art="artState"
                :aria-label="tGame('game.construction.grid')"
            />
            <div
                v-if="editable"
                ref="grid"
                class="plot-cells"
                role="group"
                :aria-label="tGame('game.construction.grid')"
                @keydown="move"
            >
                <button
                    v-for="(cell, i) in cells"
                    :key="i"
                    type="button"
                    :tabindex="i === cursor ? 0 : -1"
                    :title="cell.label"
                    :aria-label="cell.label"
                    :class="{ selected: cell.selected }"
                    @click="paint(i)"
                    @focus="cursor = i"
                >
                    {{ artState === 'failed' ? cell.fallback : '' }}
                </button>
            </div>
        </div>
    </div>
</template>
<style scoped>
.plot-grid-scroll {
    min-width: 0;
    overflow: auto;
    max-height: 50dvh;
}
.plot-grid:has(.plot-cells) {
    min-width: calc(var(--cols) * 23px);
}
.plot-grid {
    position: relative;
    width: min(100%, calc(var(--cols) * 50px));

    margin-inline: auto;
    aspect-ratio: var(--cols) / var(--rows);
    background: var(--ui-dark-panel-surface);
}
canvas,
.plot-cells {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}
canvas {
    image-rendering: pixelated;
}
.plot-cells {
    display: grid;
    grid-template-columns: repeat(var(--cols), 1fr);
    grid-template-rows: repeat(var(--rows), 1fr);
}
.plot-cells button {
    appearance: none;
    background: transparent;
    padding: 0;
    cursor: crosshair;
    border: 0.5px solid color-mix(in srgb, var(--ui-dark-panel-text) 21%, transparent);
}
.plot-cells button:is(:hover, :focus-visible, .selected) {
    background: color-mix(in srgb, var(--ui-dark-panel-positive) 30%, transparent);
    outline: 2px solid var(--ui-dark-panel-title);
    outline-offset: -2px;
}
</style>
