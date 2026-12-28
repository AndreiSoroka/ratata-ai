<script setup lang="ts">
import type { CartographyMapSnapshot } from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { locationName, tGame } from '@/shared/lib/i18n'
import { KenneyParchment } from '@/shared/ui/external'

import { drawSurface, loadMapSymbols, pixelsPerTile } from '../model/cartographyDrawing'

const props = defineProps<{
    sheet: CartographyMapSnapshot
    columns: number
    rows: number
    currentId?: string
}>()
const emit = defineEmits<{ select: [id: string] }>()
const canvas = useTemplateRef<HTMLCanvasElement>('map')
const buttons = useTemplateRef<HTMLButtonElement[]>('buttons')
const cells = computed(() => {
    const { columns, rows, sheet } = props
    const areas = new Map(sheet.areas.map((area) => [area.row * columns + area.column, area]))
    return Array.from({ length: columns * rows }, (_, index) => ({
        column: index % columns,
        row: Math.floor(index / columns),
        area: areas.get(index),
    }))
})

// Avoid minifying a full desktop canvas on phones. Use whole pixels per
// tile so that banks on opposite sides of a boundary meet exactly.
const drawingSize = computed(() => props.sheet.areas[0]?.drawing ?? { width: 96, height: 80 })
const target = ref(1000)
const scale = computed(() => Math.ceil(target.value / (props.columns * drawingSize.value.width)))
const width = computed(() => drawingSize.value.width * scale.value * props.columns)
const height = computed(() => drawingSize.value.height * scale.value * props.rows)

const loaded = ref(false)
function draw(): void {
    const context = canvas.value?.getContext('2d')
    if (!context || !loaded.value) return
    const cellWidth = width.value / props.columns
    const cellHeight = height.value / props.rows
    context.clearRect(0, 0, width.value, height.value)
    for (const { column, row, drawing } of props.sheet.areas) {
        context.save()
        context.translate(column * cellWidth, row * cellHeight)
        context.beginPath()
        context.rect(0, 0, cellWidth, cellHeight)
        context.clip()
        context.scale(
            cellWidth / (drawing.width * pixelsPerTile),
            cellHeight / (drawing.height * pixelsPerTile)
        )
        drawSurface(context, drawing, 'overview', row === 0 && column === props.columns - 1)
        context.restore()
    }
}

let resize: ResizeObserver | undefined
onMounted(() => {
    resize = new ResizeObserver(([entry]) => {
        if (entry?.contentRect.width)
            target.value = Math.min(1920, entry.contentRect.width * window.devicePixelRatio * 1.25)
    })
    if (canvas.value) resize.observe(canvas.value)
    loadMapSymbols(() => {
        loaded.value = true
    })
})
onBeforeUnmount(() => resize?.disconnect())
// Player movement sends fresh snapshots without changing the map's drawing.
watch(
    [
        () => canvas.value,
        loaded,
        width,
        height,
        () => props.sheet.instanceId,
        () => props.sheet.revision,
    ],
    draw,
    {
        flush: 'post',
    }
)

function focusArea(id: string): void {
    buttons.value?.find((button) => button.dataset.area === id)?.focus()
}
defineExpose({ focusArea })
</script>

<template>
    <KenneyParchment
        class="map-region"
        :style="{ '--columns': columns, '--rows': rows, aspectRatio: width + ' / ' + height }"
    >
        <canvas
            ref="map"
            :width="width"
            :height="height"
            role="img"
            :aria-busy="!loaded"
            :aria-label="tGame('game.cartography.overview')"
        />
        <div v-for="cell in cells" :key="cell.column + ':' + cell.row" class="map-square">
            <button
                v-if="cell.area"
                ref="buttons"
                type="button"
                :data-area="cell.area.id"
                :aria-label="locationName(cell.area.id, cell.area.name)"
                :title="locationName(cell.area.id, cell.area.name)"
                @click="emit('select', cell.area.id)"
            />
            <span
                v-else
                class="map-square-blank"
                :title="
                    tGame('game.cartography.unknownArea', {
                        column: cell.column + 1,
                        row: cell.row + 1,
                    })
                "
            />
            <span
                v-if="cell.area && cell.area.id === currentId"
                class="map-region-position"
                :title="tGame('game.cartography.heroHere')"
            />
        </div>
    </KenneyParchment>
</template>

<style scoped>
.map-region {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-columns: repeat(var(--columns), 1fr);
    grid-template-rows: repeat(var(--rows), 1fr);
    width: min(100%, clamp(420px, 120dvh - 426px, 840px));
    margin-inline: auto;
    border: 1px solid var(--ui-cartography-faint-ink);
}
.map-square {
    position: relative;
    box-shadow: inset 1px 1px var(--ui-cartography-edge);
}
.map-square-blank {
    position: absolute;
    inset: 0;
    opacity: 0.55;
    background: repeating-linear-gradient(
        45deg,
        transparent 0 7px,
        var(--ui-cartography-edge) 8px 9px
    );
}
/* Draw over the grid lines, beneath the transparent focusable hit areas. */
canvas {
    image-rendering: auto;
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1;
}
.map-square button {
    position: absolute;
    inset: 0;
    z-index: 2;
    background: transparent;
    appearance: none;
    border: 0;
    padding: 0;
    cursor: pointer;
}
.map-square button:is(:hover, :focus-visible) {
    outline: 2px solid var(--ui-cartography-ink);
    outline-offset: -2px;
}
.map-region-position {
    position: absolute;
    z-index: 2;
    pointer-events: none;
    left: 50%;
    top: 50%;
    width: 9px;
    height: 9px;
    transform: translate(-50%, -50%);
    border: 1px solid var(--ui-cartography-pose-edge);
    border-radius: 50%;
    background: var(--ui-cartography-pose);
}
</style>
