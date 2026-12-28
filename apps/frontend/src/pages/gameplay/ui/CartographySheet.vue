<script setup lang="ts">
import type {
    CartographyMapSnapshot,
    CartographySnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { cartographyName, locationName, tGame } from '@/shared/lib/i18n'
import { UiButton, UiSelect } from '@/shared/ui/common'

import {
    areaForLocation,
    detailedMapMarkers,
    floorForLocation,
    positionForMap,
} from '../model/cartographyView'
import CartographyDrawing from './CartographyDrawing.vue'
import CartographyRegion from './CartographyRegion.vue'

const props = defineProps<{
    view: CartographySnapshot
    sheet: CartographyMapSnapshot
    location?: WorldSnapshot['location']
}>()
const detailsId = ref<string>()
const drawingSize = ref(1)
const region = useTemplateRef<InstanceType<typeof CartographyRegion>>('region')
const navigation = useTemplateRef<HTMLDivElement>('navigation')
const currentId = computed(() =>
    props.location?.biome !== 'dungeon' && positionForMap(props.view, props.location?.id)
        ? props.location?.id
        : undefined
)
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

async function selectArea(id?: string): Promise<void> {
    const previousId = detailsId.value
    pickDetails(id)
    await nextTick()
    if (id) navigation.value?.querySelector('button')?.focus()
    else if (previousId) region.value?.focusArea(previousId)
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
        <div v-if="selectedFloor || selectedArea" ref="navigation" class="map-navigation">
            <UiButton v-if="selectedArea" size="small" @click="selectArea()">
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
                :sheet="sheet"
                :area="selectedArea"
                :floor="selectedFloor"
                :stairs="sheet.stairs"
                :position="pose"
                :markers="markers"
            />
        </div>
        <CartographyRegion
            v-else-if="sheet.kind === 'surface'"
            ref="region"
            :sheet="sheet"
            :columns="view.columns"
            :rows="view.rows"
            :current-id="currentId"
            @select="selectArea"
        />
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
.map-detail-scroll {
    width: min(100%, clamp(380px, 120dvh - 478px, 840px));
    min-width: 0;
    margin-inline: auto;
    max-height: 55dvh;
    overflow: auto;
}
.map-zoom {
    margin-inline-start: auto;
}
</style>
