<script setup lang="ts">
import {
    type ArrowItemId,
    type EquipmentSlotId,
    type EquipmentSnapshot,
    type InventoryActionClientMessage,
    type InventoryActionKind,
    isArrowItem,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemInstanceSnapshot,
} from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { cartographyName, itemDescription, itemName, tGame } from '@/shared/lib/i18n'
import { UiButton, UiKeyHint } from '@/shared/ui/common'
import { KenneyInputPrompt } from '@/shared/ui/external'

import { equipChoices, equipmentSummary } from '../model/equipmentSummary'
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
        equipment?: EquipmentSnapshot
        selectedAmmo?: ArrowItemId | undefined
        realTime?: number
    }>(),
    { canEat: true, canEquip: true }
)
const emit = defineEmits<{
    inventoryAction: [payload: Omit<InventoryActionClientMessage, 'type'>]
    assignHotbar: [slot: number]
    plant: []
}>()
const hotbarKeys = ['1', '2', '3', '4'] as const
const definition = computed(() => ITEM_DEFINITIONS[props.item.itemId])
const choices = computed(() =>
    props.canEquip ? equipChoices(props.item.itemId, props.equipment ?? {}) : []
)
const currentAmmo = computed(() => props.selectedAmmo === props.item.itemId)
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
function act(action: InventoryActionKind, slot?: EquipmentSlotId): void {
    if (!props.changingEquipment)
        emit('inventoryAction', {
            action,
            itemInstanceId: props.item.instanceId,
            ...(slot ? { slot } : {}),
        })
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
        <small v-if="equipmentSummary(item)">{{ equipmentSummary(item) }}</small>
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
        <template v-for="choice in choices" :key="choice.slot">
            <UiButton
                size="small"
                variant="primary"
                :disabled="choice.forbidden"
                :aria-disabled="changingEquipment || choice.forbidden || undefined"
                @click="act('equip', choices.length > 1 ? choice.slot : undefined)"
            >
                {{ choice.label }}
            </UiButton>
            <small v-if="choice.hint">{{ choice.hint }}</small>
        </template>
        <UiButton
            v-if="isArrowItem(item.itemId)"
            size="small"
            variant="primary"
            :aria-pressed="currentAmmo"
            :selected="currentAmmo"
            :aria-disabled="changingEquipment || currentAmmo || undefined"
            @click="!currentAmmo && act('select_ammo')"
            >{{
                tGame(currentAmmo ? 'game.character.usingArrows' : 'game.character.useArrows')
            }}</UiButton
        >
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
            <p class="inventory-hotbar-help">
                <UiKeyHint
                    :text="tGame('game.character.quickAccessShift')"
                    :keys="['Shift', '1–4']"
                />
            </p>
            <div
                class="inventory-hotbar-slots"
                role="group"
                :aria-label="tGame('game.character.assignItemQuickSlot', { item: slotItemName })"
            >
                <UiButton
                    size="small"
                    v-for="(slot, index) in hotbarKeys"
                    :key="slot"
                    type="button"
                    :aria-label="
                        tGame('game.character.assignItemSlot', {
                            item: slotItemName,
                            slot,
                        })
                    "
                    :aria-keyshortcuts="`Shift+${slot}`"
                    @click="emit('assignHotbar', index)"
                >
                    <KenneyInputPrompt :icon="slot" :size="24" label="" />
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
