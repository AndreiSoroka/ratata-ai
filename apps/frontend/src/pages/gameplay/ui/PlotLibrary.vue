<script setup lang="ts">
import { cityPlots, editableCityBlueprint, type PlotBlueprint } from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { tGame, tLocalized } from '@/shared/lib/i18n'
import { UiButton, UiSelect } from '@/shared/ui/common'

import { decodePlan, exportPlan, hut, loadLibrary, savePlan } from '../model/plotEditor'

const props = defineProps<{ plan: PlotBlueprint; valid: boolean }>()
const emit = defineEmits<{ load: [plan: PlotBlueprint] }>()
const library = ref(loadLibrary())
const selection = ref(0)
const templates = computed(() =>
    cityPlots.map((plot) => ({
        ...editableCityBlueprint(plot),
        name: tLocalized({ key: plot.nameKey }, plot.blueprint.name),
    }))
)
function load() {
    const selected = [...library.value, ...templates.value][selection.value]
    if (!selected) return
    const valid = decodePlan(selected)
    if (valid) emit('load', valid)
    status.value = valid ? '' : tGame('game.construction.loadError')
}
const picker = ref<HTMLInputElement>()
const status = ref('')
function save() {
    try {
        library.value = savePlan(props.plan)
        selection.value = 0
        status.value = tGame('game.construction.saved')
    } catch {
        status.value = tGame('game.construction.saveError')
    }
}
async function upload(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
        const valid = file.size <= 128 * 1024 && decodePlan(JSON.parse(await file.text()))
        if (valid) {
            emit('load', valid)
            status.value = ''
            return
        }
    } catch {
        /* Invalid JSON is reported in the same channel as invalid plans. */
    }
    status.value = tGame('game.construction.loadError')
}
function yard() {
    emit('load', {
        version: 1,
        name: tGame('game.construction.yard'),
        width: 6,
        height: 6,
        pieces: [],
    })
}
</script>
<template>
    <div class="automation-row">
        <UiButton size="small" :disabled="!valid" @click="save">{{
            tGame('game.construction.save')
        }}</UiButton>
        <UiButton size="small" :disabled="!valid" @click="exportPlan(plan)">{{
            tGame('game.construction.download')
        }}</UiButton>
        <details class="library">
            <summary>{{ tGame('game.construction.library') }}</summary>
            <div class="automation-row">
                <UiButton size="small" @click="emit('load', hut())">{{
                    tGame('game.construction.hut')
                }}</UiButton>
                <UiButton size="small" @click="yard">{{
                    tGame('game.construction.yard')
                }}</UiButton>
                <UiSelect
                    v-model="selection"
                    :border-width="4"
                    :aria-label="tGame('game.construction.library')"
                >
                    <optgroup v-if="library.length" :label="tGame('game.construction.savedPlans')">
                        <option v-for="(saved, i) in library" :key="saved.name" :value="i">
                            {{ saved.name }}
                        </option>
                    </optgroup>
                    <optgroup :label="tGame('game.construction.city')">
                        <option
                            v-for="(saved, i) in templates"
                            :key="saved.name"
                            :value="library.length + i"
                        >
                            {{ saved.name }}
                        </option>
                    </optgroup>
                </UiSelect>
                <UiButton size="small" @click="load">{{
                    tGame('game.construction.open')
                }}</UiButton>
                <UiButton size="small" @click="picker?.click()">{{
                    tGame('game.construction.upload')
                }}</UiButton>
                <input
                    ref="picker"
                    type="file"
                    hidden
                    accept=".json,application/json"
                    @change="upload"
                />
            </div>
        </details>
    </div>
    <small v-if="status" role="status">{{ status }}</small>
</template>
<style scoped>
.library {
    min-width: 0;
}
.library[open] {
    flex-basis: 100%;
}
summary {
    cursor: pointer;
}
.library .automation-row {
    margin-top: 8px;
}
.library label {
    max-width: 100%;
}
</style>
