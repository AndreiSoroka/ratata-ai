import type { ItemId, ItemInstanceSnapshot } from '@my-game-ratata/contracts'
import {
    BAKED_ITEM_IDS,
    isHerbItemId,
    ITEM_DEFINITIONS,
    itemDurability,
} from '@my-game-ratata/contracts'

import { cartographySummary, type MapDocument } from './cartographyDocument'

export interface InventoryItemInstance {
    plotId?: string
    /** Server-only key identity. Never projected in inventory snapshots. */
    lockId?: string
    mapDocument?: MapDocument
    instanceId: string
    itemId: ItemId
    quantity?: number
    durability?: number
    expiresAt?: number
    /** Original lifespan for food produced with a cooking shelf-life bonus. */
    shelfLifeMs?: number
    /** Fractional walking wear belongs to the item, even while transferred or unequipped. */
    wearDistance?: number
}

let nextItemInstanceIndex = 1

export function itemQuantity(item: InventoryItemInstance): number {
    return item.quantity ?? 1
}

/** Bulk output is split into legal stacks when it enters an inventory. */
export function createItemInstance(
    itemId: ItemId,
    quantity = 1,
    now = Date.now(),
    shelfLifeMultiplier = 1
): InventoryItemInstance {
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
        throw new RangeError('Item quantity must be a positive safe integer')
    }
    if (itemId === 'unknown_herb') {
        throw new RangeError('Unknown herb is an observation, not an item')
    }
    const prefix = isHerbItemId(itemId) ? 'plant' : itemId
    const instanceId = `${prefix}_${String(nextItemInstanceIndex)}`
    nextItemInstanceIndex += 1
    const durability = ITEM_DEFINITIONS[itemId].maxDurability
    return {
        instanceId,
        itemId,
        ...(quantity === 1 ? {} : { quantity }),
        ...(durability === undefined ? {} : { durability }),
        ...initialFreshness(itemId, now, shelfLifeMultiplier),
    }
}

function initialFreshness(
    itemId: ItemId,
    now: number,
    shelfLifeMultiplier: number
): Pick<InventoryItemInstance, 'expiresAt' | 'shelfLifeMs'> {
    const baseShelfLife = ITEM_DEFINITIONS[itemId].shelfLifeMs
    if (baseShelfLife === undefined) {
        return {}
    }
    if (
        shelfLifeMultiplier === 1 ||
        !BAKED_ITEM_IDS.some((id) => id === itemId)
    ) {
        return { expiresAt: now + baseShelfLife }
    }
    const shelfLifeMs = baseShelfLife * shelfLifeMultiplier
    return { expiresAt: now + shelfLifeMs, shelfLifeMs }
}

export function snapshotItem(
    item: InventoryItemInstance
): ItemInstanceSnapshot {
    const quantity = itemQuantity(item)
    const durability = itemDurability(item)
    return {
        instanceId: item.instanceId,
        ...(item.plotId === undefined ? {} : { plotId: item.plotId }),
        ...(item.mapDocument === undefined
            ? {}
            : { cartography: cartographySummary(item.mapDocument) }),
        itemId: item.itemId,
        ...(quantity === 1 ? {} : { quantity }),
        ...(durability === undefined ? {} : { durability }),
        ...(item.expiresAt === undefined ? {} : { expiresAt: item.expiresAt }),
    }
}
