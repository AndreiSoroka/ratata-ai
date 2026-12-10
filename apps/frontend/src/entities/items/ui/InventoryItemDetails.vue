<script setup lang="ts">
import {
    type InventoryActionKind,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemInstanceSnapshot,
} from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { cartographyName, itemDescription, itemName, tGame } from '@/shared/lib/i18n'
import { UiButton } from '@/shared/ui/common'

import { itemFreshnessLabel, itemIsFresh, useItemFreshnessClock } from '../model/itemFreshness'
import { itemSatietyLabel, itemStackLabel } from '../model/itemLabels'
import ItemCondition from './ItemCondition.vue'
const props = withDefaults(
    defineProps<{
        item: ItemInstanceSnapshot
        hasNearbyChest: boolean
        changingEquipment?: boolean
        canEat?: boolean
        canEquip?: boolean
        realTime?: number
    }>(),
    { canEat: true, canEquip: true }
)
const emit = defineEmits<{
    inventoryAction: [payload: { action: InventoryActionKind; itemInstanceId: string }]
    assignHotbar: [slot: number]
    plant: []
}>()
const definition = computed(() => ITEM_DEFINITIONS[props.item.itemId])
const providedTime = useItemFreshnessClock()
const realTime = computed(() => props.realTime ?? providedTime())
const freshness = computed(() => itemFreshnessLabel(props.item, realTime.value))
const satiety = computed(() =>
    itemIsFresh(props.item, realTime.value) ? itemSatietyLabel(props.item.itemId) : undefined
)
const edible = computed(() => props.canEat && isEdibleItem(props.item.itemId))
const spoiled = computed(() => props.item.itemId === 'spoiled_food')
const eatDisabled = computed(
    () => props.changingEquipment || !itemIsFresh(props.item, realTime.value)
)
const slotItemName = computed(() => {
    if (props.item.itemId === 'sapling') return tGame('game.character.saplingAccusative')
    if (props.item.itemId === 'food') return tGame('game.character.appleAccusative')
    return `«${itemName(props.item.itemId)}»`
})
function act(action: InventoryActionKind): void {
    if (!props.changingEquipment)
        emit('inventoryAction', { action, itemInstanceId: props.item.instanceId })
}
</script>
<template>
    <div class="inventory-actions">
        <strong>{{
            item.cartography ? cartographyName(item.cartography) : itemStackLabel(item)
        }}</strong>
        <small v-if="item.plotId" class="plot-id">{{
            tGame('game.construction.plotId', { id: item.plotId })
        }}</small>
        <template v-if="item.cartography">
            <small>{{ tGame('game.cartography.author', { name: item.cartography.author }) }}</small>
            <small>{{
                tGame('game.cartography.entries', { count: item.cartography.coverage })
            }}</small>
        </template>
        <ItemCondition :item="item" />
        <small v-if="freshness">{{ freshness }}</small>
        <small v-if="satiety">{{ satiety }}</small>
        <UiButton
            size="small"
            v-if="item.itemId === 'sapling'"
            type="button"
            :aria-disabled="changingEquipment || undefined"
            @click="!changingEquipment && emit('plant')"
        >
            {{ tGame('game.character.plantTree') }}
        </UiButton>
        <small v-if="item.itemId !== 'unknown_herb' && (definition.maxStack ?? 1) > 1"
            >{{ tGame('game.character.up') }} {{ definition.maxStack }}
            {{ tGame('game.character.inOneSlot') }}</small
        >
        <p v-if="definition.description" class="inventory-item-description">
            {{ itemDescription(item.itemId) }}
        </p>
        <UiButton
            size="small"
            variant="success"
            v-if="edible"
            type="button"
            :aria-disabled="eatDisabled || undefined"
            @click="!eatDisabled && act('eat')"
        >
            {{ tGame('game.character.eatItem') }}
        </UiButton>
        <UiButton
            size="small"
            variant="primary"
            v-if="canEquip && definition.equipmentSlots !== undefined"
            type="button"
            :aria-disabled="changingEquipment || undefined"
            @click="act('equip')"
        >
            {{ tGame('game.character.equipItem') }}
        </UiButton>
        <UiButton
            size="small"
            variant="danger"
            type="button"
            :aria-disabled="changingEquipment || undefined"
            @click="act(spoiled ? 'discard' : 'drop')"
            >{{
                tGame(spoiled ? 'game.character.discardItem' : 'game.character.dropItem')
            }}</UiButton
        >
        <UiButton
            size="small"
            v-if="hasNearbyChest"
            type="button"
            :aria-disabled="changingEquipment || undefined"
            @click="act('stash')"
            >{{ tGame('game.character.stashItem') }}</UiButton
        >
        <template v-if="edible || item.itemId === 'sapling'">
            <p class="inventory-hotbar-help">{{ tGame('game.character.quickAccessShift') }}</p>
            <div
                class="inventory-hotbar-slots"
                role="group"
                :aria-label="tGame('game.character.assignItemQuickSlot', { item: slotItemName })"
            >
                <UiButton
                    size="small"
                    v-for="slot in 4"
                    :key="slot"
                    type="button"
                    :aria-label="
                        tGame('game.character.assignItemSlot', {
                            item: slotItemName,
                            slot: slot,
                        })
                    "
                    @click="emit('assignHotbar', slot - 1)"
                >
                    {{ slot }}
                </UiButton>
            </div>
        </template>
    </div>
</template>

<style scoped>
.inventory-actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    margin-top: 10px;
    color: var(--ui-dark-panel-text);
}
.inventory-actions strong {
    color: var(--ui-dark-panel-title);
    font-size: 13px;
}
.inventory-item-description {
    margin: 2px 0 6px;
    font:
        12px/1.5 system-ui,
        sans-serif;
}
.inventory-hotbar-help {
    margin: 4px 0 0;
    font:
        14px/1.4 system-ui,
        sans-serif;
}
.inventory-hotbar-slots {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
}
.inventory-hotbar-slots button {
    min-height: 36px;
}
</style>
