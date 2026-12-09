<script setup lang="ts">
import './automationControls.css'

import {
    canAcceptInventoryItem,
    FURNACE_FUEL_OPTIONS,
    FURNACE_ITEM_IDS,
    type FurnaceClientMessage,
    type FurnaceFuel,
    type ItemId,
    type ItemInstanceSnapshot,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { itemName, tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'
import { UiButton, UiSelect } from '@/shared/ui/common'

import AutomationWindow from './AutomationWindow.vue'

const props = defineProps<{
    object: WorldObjectSnapshot
    inventory: ItemInstanceSnapshot[]
}>()
const emit = defineEmits<{ close: []; command: [command: FurnaceClientMessage] }>()
const ore = 'iron_ore'
const salvage = computed(() =>
    props.inventory.filter(({ itemId }) => FURNACE_ITEM_IDS.some((id) => id === itemId))
)
const counts = computed(() => {
    const totals = new Map<ItemId, number>()
    for (const { itemId, quantity } of props.inventory)
        totals.set(itemId, (totals.get(itemId) ?? 0) + (quantity ?? 1))
    return totals
})
const hasOre = computed(() => (counts.value.get(ore) ?? 0) > 0)
const input = ref(hasOre.value ? ore : (salvage.value[0]?.instanceId ?? ore))
const fuel = ref<FurnaceFuel>(hasFuel('wood') || !hasFuel('brushwood') ? 'wood' : 'brushwood')
const canStart = computed(
    () =>
        hasFuel(fuel.value) &&
        (input.value === ore
            ? hasOre.value
            : salvage.value.some(({ instanceId }) => instanceId === input.value))
)
const canCollect = computed(() =>
    canAcceptInventoryItem(props.inventory, { itemId: 'scrap', instanceId: '' })
)

function hasFuel(option: FurnaceFuel): boolean {
    const costs = FURNACE_FUEL_OPTIONS[option]
    return Object.entries(costs).every(
        ([id, amount]) => (counts.value.get(id as ItemId) ?? 0) >= amount
    )
}

function start(): void {
    if (!canStart.value || props.object.furnace?.status !== 'idle') return
    emit('command', {
        type: 'furnace_start',
        furnaceId: props.object.id,
        requestId: createRandomId(),
        input: input.value === ore ? { kind: 'ore' } : { kind: 'item', instanceId: input.value },
        fuel: fuel.value,
    })
    emit('close')
}

function collect(): void {
    if (!canCollect.value || props.object.furnace?.status !== 'ready') return
    emit('command', {
        type: 'furnace_collect',
        furnaceId: props.object.id,
        requestId: createRandomId(),
    })
    emit('close')
}
</script>

<template>
    <AutomationWindow
        v-if="object.furnace?.status !== 'working'"
        :title="tGame('game.world.furnace')"
        station
        @close="emit('close')"
    >
        <form
            v-if="object.furnace?.status === 'idle'"
            class="automation-form"
            @submit.prevent="start"
        >
            <label>
                {{ tGame('game.world.furnaceInput') }}
                <UiSelect v-model="input" :border-width="4">
                    <option :value="ore" :disabled="!hasOre">{{ itemName(ore) }}</option>
                    <option v-for="item in salvage" :key="item.instanceId" :value="item.instanceId">
                        {{
                            item.durability === 0
                                ? tGame('game.world.furnaceBrokenItem', {
                                      name: itemName(item.itemId),
                                  })
                                : `${itemName(item.itemId)} · ${item.durability ?? 0}`
                        }}
                    </option>
                </UiSelect>
            </label>
            <label>
                {{ tGame('game.world.furnaceFuel') }}
                <UiSelect v-model="fuel" :border-width="4">
                    <option value="wood">{{ tGame('game.world.furnaceWood') }}</option>
                    <option value="brushwood">{{ tGame('game.world.furnaceBrushwood') }}</option>
                </UiSelect>
            </label>
            <p class="automation-muted">{{ tGame('game.world.furnaceYield') }}</p>
            <UiButton type="submit" variant="primary" :disabled="!canStart">
                {{ tGame('game.world.furnaceStart') }}
            </UiButton>
        </form>
        <UiButton
            v-else-if="object.furnace?.status === 'ready'"
            :disabled="!canCollect"
            @click="collect"
        >
            {{ tGame('game.world.furnaceCollect') }}
        </UiButton>
    </AutomationWindow>
</template>
