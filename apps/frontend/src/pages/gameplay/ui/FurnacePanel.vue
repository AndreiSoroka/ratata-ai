<script setup lang="ts">
import './automationControls.css'

import {
    authoredMessage,
    canAcceptInventoryItem,
    FURNACE_FUEL_OPTIONS,
    FURNACE_ITEM_IDS,
    type FurnaceClientMessage,
    type FurnaceFuel,
    type ItemId,
    type ItemInstanceSnapshot,
    spendableItemCounts,
    spendableItemQuantity,
    workshopItemNotice,
    workshopMaterialShortfall,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { itemName, tGame, tLocalized } from '@/shared/lib/i18n'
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
const counts = computed(() => spendableItemCounts(props.inventory))
const defaultSalvage = salvage.value.find((item) => spendableItemQuantity(item) > 0)
const input = ref(
    (counts.value.get(ore) ?? 0) > 0
        ? ore
        : ((defaultSalvage ?? salvage.value[0])?.instanceId ?? ore)
)
const fuel = ref<FurnaceFuel>(hasFuel('wood') || !hasFuel('brushwood') ? 'wood' : 'brushwood')
const startBlock = computed(() => {
    if (input.value !== ore) {
        const item = salvage.value.find(({ instanceId }) => instanceId === input.value)
        if (item === undefined) return authoredMessage('furnace.itemUnavailable')
        if (spendableItemQuantity(item) === 0)
            return workshopItemNotice('furnace.itemReserved', item.itemId).textMessage
    }
    const fuelCosts = FURNACE_FUEL_OPTIONS[fuel.value]
    const costs = input.value === ore ? { iron_ore: 1, ...fuelCosts } : fuelCosts
    return workshopMaterialShortfall(
        'furnace.missingInput',
        costs,
        (id) => counts.value.get(id) ?? 0
    )?.textMessage
})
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
    if (startBlock.value || props.object.furnace?.status !== 'idle') return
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
                    <option :value="ore">{{ itemName(ore) }}</option>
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
            <p v-if="startBlock" class="automation-error" role="status">
                {{ tLocalized(startBlock) }}
            </p>
            <UiButton type="submit" variant="primary" :disabled="startBlock !== undefined">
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
