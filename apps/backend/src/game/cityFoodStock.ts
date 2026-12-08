import {
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
} from '@my-game-ratata/contracts'

import { spoilExpiredItem } from './foodSpoilage'
import { type InventoryItemInstance, itemQuantity } from './inventory'
import { availableInventoryQuantity } from './rewardReservations'

export function foodStock(inventory: readonly InventoryItemInstance[]): number {
    return inventory.reduce(
        (total, item) =>
            isEdibleItem(item.itemId) ? total + itemQuantity(item) : total,
        0
    )
}

export function isFoodFreshEnoughForSale(
    original: InventoryItemInstance,
    realNow: number
): boolean {
    const item = spoilExpiredItem(original, realNow)
    if (item.itemId === 'spoiled_food') {
        return false
    }
    const shelfLife =
        item.shelfLifeMs ?? ITEM_DEFINITIONS[item.itemId].shelfLifeMs
    return (
        shelfLife === undefined ||
        (item.expiresAt !== undefined &&
            item.expiresAt - realNow >= shelfLife / 2)
    )
}

export function marketSellableQuantity(
    inventory: InventoryItemInstance[],
    itemId: ItemId,
    realNow: number
): number {
    return inventory.reduce(
        (total, item) =>
            item.itemId === itemId && isFoodFreshEnoughForSale(item, realNow)
                ? total + availableInventoryQuantity(inventory, item.instanceId)
                : total,
        0
    )
}

export function earliestExpiryFirst(
    first: InventoryItemInstance,
    second: InventoryItemInstance
): number {
    return (
        (first.expiresAt ?? Number.MAX_SAFE_INTEGER) -
        (second.expiresAt ?? Number.MAX_SAFE_INTEGER)
    )
}
