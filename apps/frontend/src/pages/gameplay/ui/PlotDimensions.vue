<script setup lang="ts">
import { type PlotBlueprint, plotCells, type PlotHouse } from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { tGame } from '@/shared/lib/i18n'
import { UiInput, UiSelect } from '@/shared/ui/common'

import { defaultHouse } from '../model/plotEditor'

const props = defineProps<{ plan: PlotBlueprint; fixed?: boolean }>()
const emit = defineEmits<{ update: [plan: PlotBlueprint] }>()
const house = computed(() => props.plan.house)
const minimum = computed(() => {
    const cells = props.plan.pieces.flatMap(plotCells)
    return {
        width: Math.max(
            3,
            ...cells.map(({ x }) => x + 1),
            house.value ? house.value.x + house.value.width : 0
        ),
        height: Math.max(
            3,
            ...cells.map(({ y }) => y + 1),
            house.value ? house.value.y + house.value.height : 0
        ),
    }
})
const numbers = (min: number, max: number) =>
    Array.from({ length: max - min + 1 }, (_, i) => min + i)
function control(event: Event) {
    return (event.target as HTMLInputElement | HTMLSelectElement).value
}
const size = ['width', 'height'] as const
function toggle() {
    const plan = { ...props.plan }
    if (plan.house) delete plan.house
    else plan.house = defaultHouse(plan.width, plan.height)
    emit('update', plan)
}
function changeHouse(change: Partial<PlotHouse>) {
    if (!house.value) return
    const next = { ...house.value, ...change }
    const door = next.doorX + next.x - house.value.x
    next.doorX = Math.max(next.x + 1, Math.min(door, next.x + next.width - 2))
    emit('update', { ...props.plan, house: next })
}
</script>
<template>
    <div class="automation-list">
        <label>
            {{ tGame('game.construction.name') }}
            <UiInput
                maxlength="48"
                :border-width="4"
                :value="plan.name"
                @input="emit('update', { ...plan, name: control($event) })"
            />
        </label>
        <div class="dimensions">
            <label v-for="field in size" :key="field">
                {{ tGame(`game.construction.${field}`) }}
                <UiSelect
                    :border-width="4"
                    :value="plan[field]"
                    :disabled="fixed"
                    @change="emit('update', { ...plan, [field]: Number(control($event)) })"
                >
                    <option v-for="n in numbers(minimum[field], 20)" :key="n" :value="n">
                        {{ n }}
                    </option>
                </UiSelect>
            </label>
        </div>
        <label class="automation-checkbox">
            <UiInput
                type="checkbox"
                :checked="!!house"
                :disabled="fixed || plan.width < 4 || plan.height < 4"
                @change="toggle"
            />
            {{ tGame('game.construction.house') }}
        </label>
        <div v-if="house && !fixed" class="dimensions">
            <label v-for="field in size" :key="field">
                {{ tGame(`game.construction.${field}`) }}
                <UiSelect
                    :border-width="4"
                    :value="house[field]"
                    @change="changeHouse({ [field]: Number(control($event)) })"
                >
                    <option
                        v-for="n in numbers(4, plan[field] - house[field === 'width' ? 'x' : 'y'])"
                        :key="n"
                        :value="n"
                    >
                        {{ n }}
                    </option>
                </UiSelect>
            </label>
            <label
                >{{ tGame('game.construction.left') }}
                <UiSelect
                    :border-width="4"
                    :value="house.x"
                    @change="changeHouse({ x: Number(control($event)) })"
                >
                    <option v-for="n in numbers(0, plan.width - house.width)" :key="n" :value="n">
                        {{ n }}
                    </option>
                </UiSelect>
            </label>
            <label
                >{{ tGame('game.construction.top') }}
                <UiSelect
                    :border-width="4"
                    :value="house.y"
                    @change="changeHouse({ y: Number(control($event)) })"
                >
                    <option v-for="n in numbers(0, plan.height - house.height)" :key="n" :value="n">
                        {{ n }}
                    </option>
                </UiSelect>
            </label>
            <label
                >{{ tGame('game.construction.entry') }}
                <UiSelect
                    :border-width="4"
                    :value="house.doorX"
                    @change="changeHouse({ doorX: Number(control($event)) })"
                >
                    <option
                        v-for="n in numbers(house.x + 1, house.x + house.width - 2)"
                        :key="n"
                        :value="n"
                    >
                        {{ n + 1 }}
                    </option>
                </UiSelect>
            </label>
            <div class="automation-list">
                <label class="automation-checkbox"
                    ><UiInput
                        type="checkbox"
                        :checked="house.stone"
                        @change="changeHouse({ stone: !house.stone })"
                    />{{ tGame('game.construction.stone') }}</label
                >
                <label class="automation-checkbox"
                    ><UiInput
                        type="checkbox"
                        :checked="house.red"
                        @change="changeHouse({ red: !house.red })"
                    />{{ tGame('game.construction.red') }}</label
                >
            </div>
        </div>
    </div>
</template>
<style scoped>
.dimensions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
}
</style>
