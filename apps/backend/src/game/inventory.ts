import {
    displacedEquipmentSlots,
    type EquipmentSlotId,
    equipmentSlotIds,
    type EquipmentSnapshot,
    INVENTORY_CAPACITY,
    ITEM_DEFINITIONS,
    type LightSourceKind,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    type InventoryItemInstance,
    itemQuantity,
    snapshotItem,
} from './inventoryItems'
import { addInventoryItem } from './inventoryStacks'
import { reservedInventoryQuantity } from './rewardReservations'

export {
    createItemInstance,
    type InventoryItemInstance,
    itemQuantity,
    snapshotItem,
} from './inventoryItems'
export { registerUntrainedBag } from './inventoryStackPolicy'
export {
    addInventoryItem,
    addInventoryItems,
    canAddInventoryItems,
    compactHerbInventory,
    consumeInventoryItems,
    countInventoryItem,
    craftInventoryItems,
    type InventoryCosts,
} from './inventoryStacks'
export {
    transferInventoryItem,
    transferInventoryQuantity,
} from './inventoryTransfer'

export type EquipmentState = Partial<
    Record<EquipmentSlotId, InventoryItemInstance>
>
export const inventoryCapacity = INVENTORY_CAPACITY

export function snapshotEquipment(
    equipment: EquipmentState
): EquipmentSnapshot {
    const snapshot: EquipmentSnapshot = {}

    for (const slot of equipmentSlotIds) {
        const item = equipment[slot]

        if (item !== undefined) {
            snapshot[slot] = snapshotItem(item)
        }
    }

    return snapshot
}

export function equippedLightSource(
    character: Pick<GameCharacter, 'alive' | 'equipment'>
): LightSourceKind | undefined {
    const itemId = character.equipment.light?.itemId
    return character.alive && (itemId === 'torch' || itemId === 'lantern')
        ? itemId
        : undefined
}

export function preferredEquipmentSlot(
    item: InventoryItemInstance
): EquipmentSlotId | undefined {
    return ITEM_DEFINITIONS[item.itemId].equipmentSlots?.[0]
}

export function itemFitsSlot(
    item: InventoryItemInstance,
    slot: EquipmentSlotId
): boolean {
    return (
        itemQuantity(item) === 1 &&
        (ITEM_DEFINITIONS[item.itemId].equipmentSlots?.includes(slot) ?? false)
    )
}

export function removeInventoryItem(
    inventory: InventoryItemInstance[],
    instanceId: string
): InventoryItemInstance | undefined {
    const index = inventory.findIndex((item) => item.instanceId === instanceId)

    if (index === -1 || reservedInventoryQuantity(inventory, instanceId) > 0) {
        return undefined
    }

    return inventory.splice(index, 1)[0]
}

export function consumeInventoryPortion(
    inventory: InventoryItemInstance[],
    instanceId: string
): boolean {
    const index = inventory.findIndex((item) => item.instanceId === instanceId)
    const item = inventory[index]
    if (item === undefined) {
        return false
    }
    const remaining = itemQuantity(item) - 1
    if (remaining < reservedInventoryQuantity(inventory, instanceId)) {
        return false
    }
    if (remaining === 0) {
        inventory.splice(index, 1)
    } else if (remaining === 1) {
        delete item.quantity
    } else {
        item.quantity = remaining
    }
    return true
}

export function equipInventoryItem(
    inventory: InventoryItemInstance[],
    equipment: EquipmentState,
    instanceId: string,
    destination?: EquipmentSlotId
): InventoryItemInstance | undefined {
    const index = inventory.findIndex((item) => item.instanceId === instanceId)
    const item = inventory[index]

    if (
        item === undefined ||
        reservedInventoryQuantity(inventory, instanceId) > 0
    ) {
        return undefined
    }

    const slot = destination ?? preferredEquipmentSlot(item)

    if (
        slot === undefined ||
        !canEquipFromBag(inventory, equipment, item, slot)
    ) {
        return undefined
    }

    inventory.splice(index, 1)
    for (const previous of displacedEquipmentSlots(
        equipment,
        item.itemId,
        slot
    )) {
        const replaced = equipment[previous]
        if (replaced !== undefined) {
            inventory.push(replaced)
        }
        Reflect.deleteProperty(equipment, previous)
    }
    equipment[slot] = item

    return item
}

function conflictsWithAmulet(
    equipment: EquipmentState,
    item: InventoryItemInstance,
    slot: EquipmentSlotId
) {
    const other = slot === 'weapon' ? equipment.offhand : equipment.weapon
    return (
        ITEM_DEFINITIONS[item.itemId].amulet !== undefined &&
        other !== undefined &&
        ITEM_DEFINITIONS[other.itemId].amulet !== undefined
    )
}

export function canEquipFromBag(
    inventory: InventoryItemInstance[],
    equipment: EquipmentState,
    item: InventoryItemInstance,
    slot: EquipmentSlotId
): boolean {
    if (
        !itemFitsSlot(item, slot) ||
        conflictsWithAmulet(equipment, item, slot)
    ) {
        return false
    }
    // Every wearable occupies exactly one bag cell, including the incoming piece.
    return (
        inventory.length -
            1 +
            displacedEquipmentSlots(equipment, item.itemId, slot).length <=
        INVENTORY_CAPACITY
    )
}

export function equipDirect(
    equipment: EquipmentState,
    item: InventoryItemInstance,
    slot = preferredEquipmentSlot(item)
): boolean {
    if (
        slot === undefined ||
        !itemFitsSlot(item, slot) ||
        conflictsWithAmulet(equipment, item, slot) ||
        displacedEquipmentSlots(equipment, item.itemId, slot).some(
            (previous) => previous !== slot
        )
    ) {
        return false
    }

    equipment[slot] = item

    return true
}

export function unequipItem(
    inventory: InventoryItemInstance[],
    equipment: EquipmentState,
    slot: EquipmentSlotId
): InventoryItemInstance | undefined {
    const item = equipment[slot]

    if (item === undefined || !addInventoryItem(inventory, item)) {
        return undefined
    }

    Reflect.deleteProperty(equipment, slot)
    return item
}
