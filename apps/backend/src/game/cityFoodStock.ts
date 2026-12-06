import {
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
} from '@my-game-ratata/contracts'

import {
    CITY_FOOD_CONSUMPTION_PER_10_MINUTES,
    type CityState,
    periodMs,
} from './cityEconomyStock'
import { spoilExpiredItem } from './foodSpoilage'
import { type InventoryItemInstance, itemQuantity } from './inventory'
import { availableInventoryQuantity } from './rewardReservations'

const foodInterval = periodMs / CITY_FOOD_CONSUMPTION_PER_10_MINUTES

export function foodStock(inventory: readonly InventoryItemInstance[]): number {
    return inventory.reduce(
        (total, item) =>
            isEdibleItem(item.itemId) ? total + itemQuantity(item) : total,
        0
    )
}

export function consumeResidentFood(city: CityState, now: number): void {
    const previous = city.lastFoodConsumptionAt
    const intervals = Math.floor((now - previous) / foodInterval)
    if (intervals <= 0) {
        return
    }
    city.lastFoodConsumptionAt = previous + intervals * foodInterval
    const meals = city.inventory
        .flatMap((item) =>
            isEdibleItem(item.itemId) &&
            availableInventoryQuantity(city.inventory, item.instanceId) > 0
                ? [{ item, itemId: item.itemId }]
                : []
        )
        .sort((first, second) => earliestExpiryFirst(first.item, second.item))
        .slice(0, intervals)
    if (meals.length === 0) {
        return
    }
    const eaten = new Set(meals.map(({ item }) => item))
    let remainingStock = 0
    for (const item of city.inventory) {
        if (!eaten.has(item)) {
            city.inventory[remainingStock++] = item
        }
    }
    city.inventory.length = remainingStock
    city.revision += 1
    for (const [index, { itemId }] of meals.entries()) {
        const at = previous + (index + 1) * foodInterval
        if (at > now - periodMs) {
            city.history.push({ at, itemId, quantity: 1, kind: 'consumption' })
        }
    }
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
