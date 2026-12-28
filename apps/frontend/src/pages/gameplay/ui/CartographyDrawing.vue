<script setup lang="ts">
import type { CartographyMapSnapshot, Vector2 } from '@my-game-ratata/contracts'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'

import { tGame } from '@/shared/lib/i18n'
import { KenneyParchment } from '@/shared/ui/external'

import {
    drawFloor,
    drawMapPosition,
    drawPersonalMarkers,
    drawSurface,
    loadMapSymbols,
    mapSymbol,
    pixelsPerTile,
} from '../model/cartographyDrawing'
import type { AtlasPersonalMarker } from '../model/cartographyView'

const props = defineProps<{
    sheet?: Pick<CartographyMapSnapshot, 'instanceId' | 'revision'>
    area?: CartographyMapSnapshot['areas'][number]
    floor?: CartographyMapSnapshot['floors'][number]
    stairs?: CartographyMapSnapshot['stairs']
    position?: Vector2
    markers?: readonly AtlasPersonalMarker[]
    miniature?: boolean
    overview?: boolean
}>()
const canvas = useTemplateRef<HTMLCanvasElement>('map')
const mode = computed(() =>
    props.overview ? 'overview' : props.miniature ? 'miniature' : 'detail'
)
const width = computed(
    () => (props.area?.drawing.width ?? props.floor?.width ?? 96) * pixelsPerTile
)
const height = computed(
    () => (props.area?.drawing.height ?? props.floor?.height ?? 80) * pixelsPerTile
)

// Movement replaces the snapshot, but the terrain changes only with the
// sheet revision. Paint the moving marker on its own transparent layer.
const loaded = ref(false)
const resolution = computed(() => (props.area ? Math.max(1, Math.ceil(576 / width.value)) : 1))
const overlay = useTemplateRef<HTMLCanvasElement>('markers')
function drawTerrain(): void {
    const context = canvas.value?.getContext('2d')
    if (!context || !loaded.value) return
    context.setTransform(resolution.value, 0, 0, resolution.value, 0, 0)
    context.clearRect(0, 0, width.value, height.value)
    if (props.area) drawSurface(context, props.area.drawing, mode.value)
    else if (props.floor) {
        drawFloor(context, props.floor, props.stairs ?? [])
        if (!props.miniature) mapSymbol(context, 'compass', width.value - 29, 29, 39)
    }
}
function drawMarkers(): void {
    const context = overlay.value?.getContext('2d')
    if (!context) return
    context.setTransform(resolution.value, 0, 0, resolution.value, 0, 0)
    context.clearRect(0, 0, width.value, height.value)
    if (props.position) {
        drawMapPosition(
            context,
            { x: props.position.x * pixelsPerTile, y: props.position.y * pixelsPerTile },
            props.miniature ? 12 : 7
        )
    }
    if (!props.miniature && props.markers?.length) drawPersonalMarkers(context, props.markers)
}
onMounted(() =>
    loadMapSymbols(() => {
        loaded.value = true
    })
)
watch(
    [
        () => canvas.value,
        loaded,
        width,
        height,
        mode,
        () => props.sheet?.instanceId,
        () => props.sheet?.revision,
        () => (props.sheet ? props.area?.id : props.area),
        () => (props.sheet ? props.floor?.id : props.floor),
        () => (props.sheet ? undefined : props.stairs),
    ],
    drawTerrain,
    { flush: 'post' }
)
watch(
    [
        () => overlay.value,
        resolution,
        width,
        height,
        mode,
        () => props.position?.x,
        () => props.position?.y,
        () => props.markers,
    ],
    drawMarkers,
    { flush: 'post' }
)
</script>

<template>
    <KenneyParchment class="map-drawing">
        <canvas
            ref="map"
            :width="width * resolution"
            :height="height * resolution"
            role="img"
            :aria-busy="!loaded"
            :aria-label="tGame('game.cartography.drawing')"
        />
        <canvas
            v-if="position || (!miniature && markers?.length)"
            ref="markers"
            class="map-overlay"
            :width="width * resolution"
            :height="height * resolution"
            aria-hidden="true"
        />
        <span v-if="position" class="visually-hidden">{{
            tGame('game.cartography.heroHere')
        }}</span>
        <ul
            v-if="!miniature && markers?.length"
            class="map-personal-markers"
            :aria-label="tGame('game.cartography.personalMarkers')"
        >
            <li v-for="marker in markers" :key="marker.id">
                <strong>N{{ marker.number }}</strong> {{ marker.name }}
            </li>
        </ul>
    </KenneyParchment>
</template>

<style scoped>
.map-drawing {
    position: relative;
    margin-inline: auto;
    border: 1px solid var(--ui-cartography-faint-ink);
    box-sizing: border-box;
}
canvas {
    display: block;
    width: 100%;
    height: auto;
}
.map-overlay {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
}
.map-personal-markers {
    display: flex;
    flex-wrap: wrap;
    max-block-size: 4.5rem;
    overflow: auto;
    gap: 4px 14px;
    margin: 0;
    padding: 5px 8px;
    list-style: none;
    color: var(--ui-cartography-ink);
    border-block-start: 1px solid var(--ui-cartography-faint-ink);
}
.visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
</style>
