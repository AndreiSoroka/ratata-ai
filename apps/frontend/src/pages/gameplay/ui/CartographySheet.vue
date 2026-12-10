<script setup lang="ts">
import type {
    CartographyMapSnapshot,
    CartographySnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { cartographyName, locationName, tGame } from '@/shared/lib/i18n'
import { UiButton, UiSelect } from '@/shared/ui/common'
import { KenneyParchment } from '@/shared/ui/external'

import {
    areaForLocation,
    detailedMapMarkers,
    floorForLocation,
    positionForMap,
} from '../model/cartographyView'
import CartographyDrawing from './CartographyDrawing.vue'

const props = defineProps<{
    view: CartographySnapshot
    sheet: CartographyMapSnapshot
    location?: WorldSnapshot['location']
}>()
const detailsId = ref<string>()
const drawingSize = ref(1)
const cells = computed(() => {
    const { columns, rows } = props.view
    const areas = new Map(props.sheet.areas.map((area) => [area.row * columns + area.column, area]))
    return Array.from({ length: columns * rows }, (_, index) => {
        const column = index % columns
        const row = Math.floor(index / columns)
        return { column, row, area: areas.get(index) }
    })
})
const selectedArea = computed(() => areaForLocation(props.sheet, detailsId.value))
const selectedFloor = computed(() => floorForLocation(props.sheet, detailsId.value))
const markers = computed(() =>
    detailedMapMarkers(props.view, selectedArea.value, selectedFloor.value)
)
const pose = computed(() => positionForMap(props.view, detailsId.value))
const coverage = computed(() => {
    const count = props.sheet.coverage
    const total = props.view.columns * props.view.rows
    return { count, total, percentage: total > 0 ? Math.round((count / total) * 100) : 0 }
})

watch(
    () => props.sheet.instanceId,
    () =>
        pickDetails(
            props.sheet.kind === 'dungeon'
                ? (floorForLocation(props.sheet, props.location?.id) ?? props.sheet.floors[0])?.id
                : undefined
        ),
    { immediate: true }
)

function pickDetails(id?: string): void {
    detailsId.value = id
    drawingSize.value = 1
}
</script>

<template>
    <div class="cartography-sheet">
        <div class="map-sheet-title">
            <strong>{{ cartographyName(sheet) }}</strong>
            <span v-if="sheet.kind === 'surface'">
                {{
                    tGame('game.cartography.coverage', {
                        known: coverage.count,
                        total: coverage.total,
                    })
                }}
                · {{ coverage.percentage }}%
            </span>
            <span v-else>{{ tGame('game.cartography.entries', { count: sheet.coverage }) }}</span>
        </div>
        <div v-if="selectedFloor || selectedArea" class="map-navigation">
            <UiButton v-if="selectedArea" size="small" @click="pickDetails()">
                {{ tGame('game.cartography.overview') }}
            </UiButton>
            <span v-if="selectedArea">{{ locationName(selectedArea.id, selectedArea.name) }}</span>
            <label v-if="sheet.kind === 'dungeon'">
                {{ tGame('game.cartography.map') }}
                <UiSelect :model-value="detailsId" @update:model-value="pickDetails">
                    <option v-for="floor in sheet.floors" :key="floor.id" :value="floor.id">
                        {{ tGame('game.cartography.floor', { floor: floor.floor }) }}
                    </option>
                </UiSelect>
            </label>
            <span v-if="selectedFloor">
                {{
                    tGame('game.cartography.roomCoverage', {
                        known: selectedFloor.rooms.length,
                        total: selectedFloor.roomCount,
                    })
                }}
            </span>
            <div class="map-zoom">
                <UiButton
                    size="small"
                    :aria-label="tGame('game.cartography.zoomOut')"
                    :disabled="drawingSize <= 1"
                    @click="drawingSize -= 0.5"
                    >−</UiButton
                >
                <UiButton
                    size="small"
                    :aria-label="tGame('game.cartography.zoomIn')"
                    :disabled="drawingSize >= 2.5"
                    @click="drawingSize += 0.5"
                    >+</UiButton
                >
            </div>
        </div>
        <div v-if="selectedArea || selectedFloor" class="map-detail-scroll">
            <CartographyDrawing
                :style="{ width: drawingSize * 100 + '%' }"
                :area="selectedArea"
                :floor="selectedFloor"
                :stairs="sheet.stairs"
                :position="pose"
                :markers="markers"
            />
        </div>
        <KenneyParchment
            v-else-if="sheet.kind === 'surface'"
            class="map-region"
            :style="{ gridTemplateColumns: 'repeat(' + view.columns + ', minmax(0, 1fr))' }"
        >
            <div v-for="cell in cells" :key="cell.column + ':' + cell.row" class="map-square">
                <UiButton
                    v-if="cell.area"
                    class="map-square-button"
                    :aria-label="locationName(cell.area.id, cell.area.name)"
                    :title="locationName(cell.area.id, cell.area.name)"
                    @click="pickDetails(cell.area.id)"
                >
                    <CartographyDrawing miniature overview :area="cell.area" />
                </UiButton>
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
                    v-if="
                        view.learned &&
                        view.pose &&
                        location?.biome !== 'dungeon' &&
                        location?.column === cell.column &&
                        location?.row === cell.row
                    "
                    class="map-region-position"
                    :title="tGame('game.cartography.heroHere')"
                />
            </div>
        </KenneyParchment>
        <p v-else>{{ tGame('game.cartography.unknown') }}</p>
    </div>
</template>

<style scoped>
.cartography-sheet {
    display: grid;
    gap: 8px;
}
.map-sheet-title,
.map-navigation,
.map-zoom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
}
.map-sheet-title {
    justify-content: space-between;
}
.map-region {
    display: grid;
    width: min(100%, 500px);
    margin-inline: auto;
    border: 1px solid var(--ui-cartography-faint-ink);
}
.map-square {
    position: relative;
    min-width: 0;
    aspect-ratio: 1.2;
    border: 1px solid var(--ui-cartography-faint-ink);
}
.map-square-button {
    display: block;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    padding: 0;
}
.map-square-blank {
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0.55;
    background: repeating-linear-gradient(
        45deg,
        transparent 0 7px,
        var(--ui-cartography-edge) 8px 9px
    );
}
.map-region-position {
    position: absolute;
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
.map-detail-scroll {
    max-height: 55dvh;
    overflow: auto;
}
.map-zoom {
    margin-inline-start: auto;
}
</style>
