<script setup lang="ts">
import type { CartographyMapSnapshot, Vector2 } from '@my-game-ratata/contracts'
import { computed, onMounted, useTemplateRef, watchPostEffect } from 'vue'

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

function draw(): void {
    const context = canvas.value?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width.value, height.value)
    if (props.area) drawSurface(context, props.area.drawing, mode.value)
    else if (props.floor) drawFloor(context, props.floor, props.stairs ?? [])
    if (props.position) {
        drawMapPosition(
            context,
            { x: props.position.x * pixelsPerTile, y: props.position.y * pixelsPerTile },
            props.miniature ? 12 : 7
        )
    }
    if (!props.miniature && props.markers?.length) drawPersonalMarkers(context, props.markers)
    if (!props.miniature) mapSymbol(context, 'compass', width.value - 29, 29, 39)
}
onMounted(() => loadMapSymbols(draw))
watchPostEffect(draw)
</script>

<template>
    <KenneyParchment class="map-drawing">
        <canvas
            ref="map"
            :width="width"
            :height="height"
            role="img"
            :aria-label="tGame('game.cartography.drawing')"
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
