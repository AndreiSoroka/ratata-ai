import {
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
} from '@my-game-ratata/contracts'

import { LOW_RESIDENT_FOOD_PORTIONS } from './cityEconomyStock'
import { isFreshFood } from './foodRecovery'
import { spoilExpiredItem } from './foodSpoilage'
import { type InventoryItemInstance, itemQuantity } from './inventory'
import {
    availableInventoryQuantity,
    reservedInventoryQuantity,
} from './rewardReservations'

/** Residents can eat today's remaining fresh portions even when they are too old for sale. */
export function residentFoodPortions(
    inventory: readonly InventoryItemInstance[],
    realNow: number
): number {
    let portions = 0
    for (const item of inventory) {
        if (isFreshFood(item, realNow)) {
            portions += Math.max(
                0,
                itemQuantity(item) -
                    reservedInventoryQuantity(inventory, item.instanceId)
            )
        }
    }
    return portions
}

export function residentFoodLevel(
    portions: number
): 'sufficient' | 'low' | 'empty' {
    if (portions === 0) {
        return 'empty'
    }
    return portions <= LOW_RESIDENT_FOOD_PORTIONS ? 'low' : 'sufficient'
}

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
