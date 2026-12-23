<script setup lang="ts">
import './inventoryOverlay.css'

import {
    characterEquipmentSlots,
    type CharacterSnapshot,
    CHEST_INTERACTION_RANGE,
    chestInteractionDistance,
    type EquipmentActionKind,
    type EquipmentSlotId,
    INVENTORY_CAPACITY,
    type InventoryActionClientMessage,
    ITEM_DEFINITIONS,
    type ItemInstanceSnapshot,
    type WorldChestSnapshot,
} from '@my-game-ratata/contracts'
import { computed, inject, nextTick, ref, watch } from 'vue'

import {
    InventoryEquipment,
    InventoryItemDetails,
    ItemCondition,
    itemFreshnessLabel,
    itemStackLabel,
    itemTooltip,
    useItemFreshnessClock,
} from '@/entities/items'
import { gameUiSoundKey } from '@/pages/gameplay/model/gameUiSound'
import { tGame } from '@/shared/lib/i18n'
import { itemAssetCatalog } from '@/shared/lib/item-assets'
import { ItemSlot } from '@/shared/ui/common'
import { UiButton } from '@/shared/ui/common'
import { UiFrame } from '@/shared/ui/common'

import { type HotbarItemId, isHotbarItem } from '../model/hotbarBindings'
import { inventoryKey } from '../model/inventoryKeyboard'
import { useInventoryFocus } from '../model/useInventoryFocus'
import EquipmentChangeProgress from './EquipmentChangeProgress.vue'

const props = defineProps<{
    character: CharacterSnapshot
    chests: WorldChestSnapshot[]
    gold?: number
    serverTime?: number
}>()

const emit = defineEmits<{
    close: []
    cancelEquipment: []
    plant: []
    assignHotbar: [payload: { slot: number; itemId: HotbarItemId }]
    equipmentAction: [
        payload: {
            action: EquipmentActionKind
            slot: EquipmentSlotId
        },
    ]
    inventoryAction: [payload: Omit<InventoryActionClientMessage, 'type'>]
}>()

const panel = ref<HTMLElement>()
const focusSurface = useInventoryFocus(panel, () => emit('close'))
const playUiSound = inject(gameUiSoundKey)
const selectedItemId = ref<string>()
const equipmentSelection = ref<EquipmentSlotId | 'ammo'>()
const focusedItemId = ref<string>()
const assignedSlot = ref<{ slot: number; itemId: HotbarItemId }>()
const realTime = useItemFreshnessClock()
const inventorySlots = computed(() =>
    Array.from({ length: INVENTORY_CAPACITY }, (_, index) => props.character.inventory[index])
)
const selectedItem = computed(() =>
    props.character.inventory.find((item) => item.instanceId === selectedItemId.value)
)
const canEquipSelected = computed(() => {
    const item = selectedItem.value
    const slot = item && ITEM_DEFINITIONS[item.itemId].equipmentSlots?.[0]
    return slot !== undefined && characterEquipmentSlots[props.character.archetype].includes(slot)
})
const inspectedItem = computed(() => {
    if (equipmentSelection.value || selectedItem.value) return undefined
    return props.character.inventory.find((item) => item.instanceId === focusedItemId.value)
})
const canEat = computed(() => props.character.creatureType !== 'undead')
const hasNearbyChest = computed(() =>
    props.chests.some(
        (chest) =>
            chest.kind !== 'corpse' &&
            chestInteractionDistance(props.character.position, chest.position, chest.bounds) <=
                CHEST_INTERACTION_RANGE
    )
)

watch(selectedItemId, () => {
    assignedSlot.value = undefined
})

function assignHotbar(slot: number, item: ItemInstanceSnapshot | undefined): void {
    const itemId = item?.itemId
    if (!isHotbarItem(itemId) || (itemId !== 'sapling' && !canEat.value)) return
    emit('assignHotbar', { slot, itemId })
    assignedSlot.value = { slot, itemId }
}

function onKey(event: KeyboardEvent): void {
    const digit = /^Digit([1-4])$/.exec(event.code)
    if (digit && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        if (event.repeat) return
        const focusedSlot =
            event.target instanceof HTMLElement
                ? event.target.closest<HTMLElement>('.inventory-slot')
                : null
        const item = focusedSlot
            ? props.character.inventory.find(
                  (item) => item.instanceId === focusedSlot.dataset.itemInstanceId
              )
            : selectedItem.value
        assignHotbar(Number(digit[1]) - 1, item)
        return
    }
    inventoryKey(
        event,
        panel.value,
        () => emit('close'),
        (fromActions) => {
            if (fromActions) selectedItemId.value = undefined
            playSlotSound()
        }
    )
}

watch(
    [
        () => props.character.inventory.map((item) => item.instanceId),
        () => props.character.equipmentChange?.id,
    ],
    ([ids, change], [previousIds, previousChange]) => {
        const selected = selectedItemId.value
        const selectedRemoved = selected !== undefined && !ids.includes(selected)
        if (selectedRemoved) selectedItemId.value = undefined
        const focused = document.activeElement
        if (!focused || !panel.value?.contains(focused)) return

        const actionHadFocus = selectedRemoved && focused.closest('.inventory-actions')
        const progressHadFocus =
            previousChange && !change && focused.closest('.equipment-change-progress')
        if (!actionHadFocus && !progressHadFocus) return

        // Keep the keyboard cursor at the same cell when the server removes an item.
        const slotIndex = selected === undefined ? 0 : previousIds.indexOf(selected)
        restoreFocus(focused, slotIndex, !selectedRemoved)
    }
)

function restoreFocus(
    previousFocus: Element | null,
    slotIndex: number,
    preferAction: boolean
): void {
    void nextTick(() => {
        const surface = panel.value
        if (
            !surface?.isConnected ||
            ![previousFocus, document.body].includes(document.activeElement)
        )
            return
        const action = preferAction
            ? surface.querySelector<HTMLButtonElement>('.inventory-actions button:not(:disabled)')
            : null
        const slot =
            surface.querySelectorAll<HTMLButtonElement>('.inventory-slot')[Math.max(0, slotIndex)]
        const nextFocus = action ?? slot
        nextFocus?.focus()
    })
}

function selectItem(item: ItemInstanceSnapshot | undefined): void {
    selectedItemId.value = selectedItemId.value === item?.instanceId ? undefined : item?.instanceId
    if (selectedItemId.value) {
        playSlotSound()
        void nextTick(() =>
            panel.value
                ?.querySelector<HTMLButtonElement>('.inventory-actions button:not(:disabled)')
                ?.focus()
        )
    }
}

function playSlotSound(): void {
    playUiSound?.('uiSlotSelect')
}

function itemName(item: ItemInstanceSnapshot): string {
    return itemStackLabel(item)
}
</script>

<template>
    <aside
        ref="panel"
        class="inventory-overlay"
        role="dialog"
        aria-modal="false"
        tabindex="-1"
        :aria-label="tGame('game.character.inventoryAndEquipment')"
        @pointerdown.stop="focusSurface"
        @click.stop
        @keydown.stop="onKey"
        @keyup.stop
    >
        <EquipmentChangeProgress
            v-if="character.equipmentChange"
            class="inventory-overlay__change"
            :change="character.equipmentChange"
            :server-time="serverTime"
            @cancel="emit('cancelEquipment')"
        />
        <InventoryEquipment
            v-model:selection="equipmentSelection"
            :character="character"
            @focusin="!character.equipmentChange && (selectedItemId = undefined)"
            :changing-equipment="character.equipmentChange !== undefined"
            @unequip="emit('equipmentAction', { action: 'unequip', slot: $event })"
        />

        <section
            class="inventory-overlay__inventory game-frame-host"
            @focusin="equipmentSelection = undefined"
            :aria-label="tGame('game.character.inventoryPanel')"
        >
            <UiFrame variant="window" />
            <header class="inventory-overlay__header">
                <h2>{{ tGame('game.character.inventoryPanel') }}</h2>
                <span class="inventory-capacity" :aria-label="tGame('game.character.occupiedSlots')"
                    >{{ character.inventory.length }} / {{ INVENTORY_CAPACITY }}</span
                >
                <UiButton
                    size="small"
                    class="inventory-overlay__close"
                    type="button"
                    :aria-label="tGame('game.character.closeInventory')"
                    @click="emit('close')"
                >
                    ×
                </UiButton>
            </header>

            <p
                class="inventory-gold game-frame-host"
                :aria-label="tGame('game.trade.goldExchangeOffer')"
            >
                <UiFrame variant="inset" />{{ tGame('game.character.gold') }} {{ gold ?? '—' }} ◈
            </p>
            <div class="inventory-grid" :aria-label="tGame('game.character.inventorySlots')">
                <ItemSlot
                    as="button"
                    v-for="(item, index) in inventorySlots"
                    :key="index"
                    class="inventory-slot"
                    :data-filled="Boolean(item)"
                    :empty="!item"
                    :selected="Boolean(item) && item?.instanceId === selectedItemId"
                    :quantity="item?.quantity"
                    :src="item ? itemAssetCatalog[item.itemId].src : undefined"
                    :alt="item ? itemName(item) : undefined"
                    :data-item-instance-id="item?.instanceId"
                    :class="{
                        'inventory-slot--selected':
                            Boolean(item) && item?.instanceId === selectedItemId,
                    }"
                    type="button"
                    :aria-label="
                        item === undefined
                            ? tGame('game.character.emptySlot', { number: index + 1 })
                            : itemName(item)
                    "
                    :title="item ? itemTooltip(item, realTime()) : undefined"
                    @focus="focusedItemId = item?.instanceId"
                    @click="selectItem(item)"
                />
            </div>

            <div v-if="inspectedItem" class="inventory-inspection">
                <strong>{{ itemName(inspectedItem) }}</strong
                ><ItemCondition :item="inspectedItem" />
                <small v-if="inspectedItem.expiresAt !== undefined">
                    {{ itemFreshnessLabel(inspectedItem, realTime()) }}
                </small>
            </div>
            <InventoryItemDetails
                v-if="selectedItem"
                :item="selectedItem"
                :equipment="character.equipment"
                :selected-ammo="character.ammunition?.itemId"
                :has-nearby-chest="hasNearbyChest"
                :changing-equipment="character.equipmentChange !== undefined"
                :can-eat="canEat"
                :can-equip="canEquipSelected"
                @inventory-action="emit('inventoryAction', $event)"
                @assign-hotbar="assignHotbar($event, selectedItem)"
                @plant="emit('plant')"
            />
            <p v-if="assignedSlot !== undefined" class="inventory-hotbar-help" role="status">
                {{
                    assignedSlot.itemId === 'sapling'
                        ? tGame('game.character.saplingAssigned')
                        : assignedSlot.itemId === 'food'
                          ? tGame('game.character.appleAssigned')
                          : tGame('game.character.foodAssigned')
                }}
                {{ tGame('game.character.slot') }} {{ assignedSlot.slot + 1
                }}{{ tGame('game.character.closeYourInventoryAndPress') }}
                {{ assignedSlot.slot + 1 }}.
            </p>
        </section>
    </aside>
</template>
