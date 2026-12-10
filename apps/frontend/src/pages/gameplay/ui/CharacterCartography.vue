<script setup lang="ts">
import type {
    CartographyCommand,
    CharacterSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { cartographyFieldMaps } from '@/game/ui/cartographyActions'
import { cartographyName, tGame } from '@/shared/lib/i18n'
import { UiButton, UiSelect } from '@/shared/ui/common'

import { areaForLocation, hasPaper, mapForLocation, surveyInRange } from '../model/cartographyView'
import CartographySheet from './CartographySheet.vue'

const props = defineProps<{ snapshot?: WorldSnapshot; player: CharacterSnapshot }>()
const emit = defineEmits<{ command: [message: CartographyCommand]; sketch: [] }>()
const view = computed(() => props.snapshot?.cartography)
const location = computed(() => props.snapshot?.location)
const selectedId = ref<string>()
const mergeIds = ref<string[]>([])
const merging = ref(false)
const maps = computed(() => view.value?.maps ?? [])
const selected = computed(() =>
    maps.value.find(({ instanceId }) => instanceId === selectedId.value)
)
const matchingSheet = computed(() =>
    selected.value &&
    location.value &&
    (location.value.biome === 'dungeon'
        ? selected.value.kind === 'dungeon' && selected.value.key === location.value.dungeonId
        : selected.value.kind === 'surface')
        ? selected.value
        : undefined
)
const nearSurvey = computed(() =>
    surveyInRange(props.snapshot, props.player, matchingSheet.value?.instanceId)
)
const currentRoomSketched = computed(
    () => matchingSheet.value && view.value?.sketchedOn?.includes(matchingSheet.value.instanceId)
)
const canStart = computed(
    () =>
        props.player.alive &&
        view.value?.learned &&
        (matchingSheet.value || (!selected.value && hasPaper(props.player)))
)
const mergeCandidates = computed(() =>
    selected.value ? maps.value.filter(({ key }) => key === selected.value?.key) : []
)
watch(
    [maps, () => location.value?.id],
    () => {
        if (selectedId.value === '') return
        if (maps.value.some(({ instanceId }) => instanceId === selectedId.value)) return
        const active = props.snapshot && cartographyFieldMaps(props.snapshot)[0]
        const map = mapForLocation(view.value, location.value?.id) ?? active ?? maps.value[0]
        if (map) selectedId.value = map.instanceId
    },
    { immediate: true }
)
watch(
    selectedId,
    () => {
        merging.value = false
        mergeIds.value = selectedId.value ? [selectedId.value] : []
    },
    { immediate: true }
)
function work(action: 'survey' | 'sketch'): void {
    if (!canStart.value) return
    const mapId = matchingSheet.value?.instanceId
    const sheet = mapId ? { mapId } : {}
    const point = nearSurvey.value
    if (action === 'survey' && !point) return
    const command: CartographyCommand =
        action === 'survey'
            ? { type: 'cartography', action, ...sheet, pointId: point!.id }
            : { type: 'cartography', action, ...sheet }
    emit('sketch')
    emit('command', command)
}
function flipMerge(instanceId: string): void {
    mergeIds.value = mergeIds.value.includes(instanceId)
        ? mergeIds.value.filter((id) => id !== instanceId)
        : [...mergeIds.value, instanceId]
}
function merge(): void {
    if (mergeIds.value.length < 2) return
    emit('command', { type: 'cartography', action: 'merge', mapIds: mergeIds.value })
    merging.value = false
}
</script>

<template>
    <div class="character-cartography">
        <header class="map-toolbar">
            <label v-if="maps.length || (view?.learned && hasPaper(player))" class="map-sheet">
                {{ tGame('game.cartography.chooseSheet') }}
                <UiSelect v-model="selectedId">
                    <option v-if="view?.learned && hasPaper(player)" value="">
                        {{ tGame('game.cartography.newSheet') }}
                    </option>
                    <option v-for="map in maps" :key="map.instanceId" :value="map.instanceId">
                        {{ cartographyName(map) }} · {{ map.coverage }} · {{ map.author }}
                    </option>
                </UiSelect>
            </label>
            <div v-if="view?.learned" class="map-actions">
                <UiButton
                    v-if="location?.biome !== 'dungeon'"
                    size="small"
                    :disabled="!canStart || !nearSurvey"
                    @click="work('survey')"
                >
                    {{ tGame('game.cartography.survey') }}
                </UiButton>
                <UiButton
                    v-else
                    size="small"
                    :disabled="!canStart || !view.canSketchRoom || currentRoomSketched"
                    @click="work('sketch')"
                >
                    {{ tGame('game.cartography.sketch') }}
                </UiButton>
                <UiButton
                    v-if="selected && view.canCopy"
                    size="small"
                    :disabled="!selected.coverage || !hasPaper(player)"
                    @click="
                        emit('command', {
                            type: 'cartography',
                            action: 'copy',
                            mapId: selected.instanceId,
                        })
                    "
                >
                    {{ tGame('game.cartography.copy') }}
                </UiButton>
                <UiButton
                    v-if="view.canMerge && mergeCandidates.length > 1"
                    size="small"
                    :aria-expanded="merging"
                    @click="merging = !merging"
                >
                    {{ tGame('game.cartography.merge') }}
                </UiButton>
            </div>
        </header>
        <fieldset v-if="merging" class="map-merge">
            <legend>{{ tGame('game.cartography.mergeSheets') }}</legend>
            <UiButton
                v-for="sheet in mergeCandidates"
                :key="sheet.instanceId"
                :selected="mergeIds.includes(sheet.instanceId)"
                :aria-pressed="mergeIds.includes(sheet.instanceId)"
                size="small"
                @click="flipMerge(sheet.instanceId)"
            >
                {{ cartographyName(sheet) }} · {{ sheet.coverage }} · {{ sheet.author }}
            </UiButton>
            <UiButton
                size="small"
                :disabled="mergeIds.length < 2 || !hasPaper(player)"
                @click="merge"
            >
                {{ tGame('game.cartography.merge') }}
            </UiButton>
        </fieldset>
        <p v-if="!selected">
            {{
                selectedId === ''
                    ? tGame('game.cartography.newSheet')
                    : tGame('game.cartography.empty')
            }}
            <template v-if="!view?.learned">{{ tGame('game.cartography.lessonHint') }}</template>
        </p>
        <template v-else-if="view">
            <CartographySheet :sheet="selected" :view="view" :location="location" />
            <p
                v-if="
                    view?.learned &&
                    location &&
                    selected.observations[location.id] &&
                    !areaForLocation(selected, location.id)
                "
            >
                {{
                    tGame('game.cartography.surveyProgress', {
                        count: selected.observations[location.id]!,
                        total: view.surveyRequired ?? 3,
                    })
                }}
            </p>
        </template>
    </div>
</template>

<style scoped>
.character-cartography {
    display: grid;
    gap: 12px;
}
.character-cartography p {
    margin: 0;
}
.map-toolbar,
.map-actions,
.map-merge {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
}
.map-sheet {
    display: flex;
    flex: 1 1 200px;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
}
.map-sheet .ui-select {
    max-width: 100%;
}
</style>
