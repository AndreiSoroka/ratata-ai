<script setup lang="ts">
import type {
    CartographyCommand,
    CharacterSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { cartographyFieldMaps, hasCartographyPaper } from '@/game/ui/cartographyActions'
import { cartographyName, tGame } from '@/shared/lib/i18n'
import { UiButton, UiSelect } from '@/shared/ui/common'

import { areaForLocation, mapForLocation } from '../model/cartographyView'
import CartographySheet from './CartographySheet.vue'

const props = defineProps<{ snapshot?: WorldSnapshot; player: CharacterSnapshot }>()
const emit = defineEmits<{ command: [message: CartographyCommand] }>()
const view = computed(() => props.snapshot?.cartography)
const location = computed(() => props.snapshot?.location)
const selectedId = ref<string>()
const mergeIds = ref<string[]>([])
const merging = ref(false)
const maps = computed(() => view.value?.maps ?? [])
const selected = computed(() =>
    maps.value.find(({ instanceId }) => instanceId === selectedId.value)
)
const mergeCandidates = computed(() =>
    selected.value ? maps.value.filter(({ key }) => key === selected.value?.key) : []
)
watch(
    [maps, () => location.value?.id],
    () => {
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
            <label v-if="maps.length" class="map-sheet">
                {{ tGame('game.cartography.chooseSheet') }}
                <UiSelect v-model="selectedId">
                    <option v-for="map in maps" :key="map.instanceId" :value="map.instanceId">
                        {{ cartographyName(map) }} · {{ map.coverage }} · {{ map.author }}
                    </option>
                </UiSelect>
            </label>
            <div v-if="view?.learned && selected" class="map-actions">
                <UiButton
                    v-if="selected && view.canCopy"
                    size="small"
                    :disabled="!selected.coverage || !hasCartographyPaper(player)"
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
                :disabled="mergeIds.length < 2 || !hasCartographyPaper(player)"
                @click="merge"
            >
                {{ tGame('game.cartography.merge') }}
            </UiButton>
        </fieldset>
        <p v-if="!selected">
            {{ tGame('game.cartography.empty') }}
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
