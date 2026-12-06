import {
    getWorldLocationDefinition,
    ITEM_DEFINITIONS,
    type ItemId,
    type MarketItemId,
    type MarketRow,
    type MarketSnapshot,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'

import { CITY_COMMODITIES, type CityState, periodMs } from './cityEconomyStock'
import { spoilExpiredItem } from './foodSpoilage'
import { type InventoryItemInstance, itemQuantity } from './inventory'

function isDiscardableStock(
    item: InventoryItemInstance,
    realNow: number
): boolean {
    return spoilExpiredItem(item, realNow).itemId === 'spoiled_food'
}

export function spoilCityStock(city: CityState, realNow: number): void {
    const inventory = city.inventory
    const firstDiscard = inventory.findIndex((item) =>
        isDiscardableStock(item, realNow)
    )
    if (firstDiscard !== -1) {
        let next = firstDiscard
        for (
            let index = firstDiscard + 1;
            index < inventory.length;
            index += 1
        ) {
            const item = inventory[index]
            if (item !== undefined && !isDiscardableStock(item, realNow)) {
                inventory[next++] = item
            }
        }
        inventory.length = next
        city.revision += 1
    }
}

/** Price quotes exclude expired goods without mutating warehouse inventory. */
export function cityMarketSnapshot(
    city: CityState,
    cityId: string,
    now: number,
    realNow: number
): MarketSnapshot {
    const stock = new Map<ItemId, number>()
    for (const item of city.inventory) {
        if (!isDiscardableStock(item, realNow)) {
            stock.set(
                item.itemId,
                (stock.get(item.itemId) ?? 0) + itemQuantity(item)
            )
        }
    }
    const delivered = new Map<MarketItemId, number>()
    const consumed = new Map<MarketItemId, number>()
    const cutoff = now - periodMs
    for (const event of city.history) {
        if (event.at > cutoff) {
            const totals = event.kind === 'delivery' ? delivered : consumed
            totals.set(
                event.itemId,
                (totals.get(event.itemId) ?? 0) + event.quantity
            )
        }
    }
    return {
        cityId,
        cityName: getWorldLocationDefinition(cityId)?.name ?? cityId,
        revision: city.revision,
        rows: CITY_COMMODITIES.map((definition) => {
            const row: MarketRow = {
                itemId: definition.itemId,
                label: ITEM_DEFINITIONS[definition.itemId].name,
                stock: stock.get(definition.itemId) ?? 0,
                target: definition.target,
                capacity: definition.target * 2,
                basePrice: definition.basePrice,
                ...(definition.fixedPrice === true ? { fixedPrice: true } : {}),
                consumptionPer10Minutes: definition.consumption,
                buyPrice: null,
                sellPrice: null,
                deliveredLast10Minutes: delivered.get(definition.itemId) ?? 0,
                consumedLast10Minutes: consumed.get(definition.itemId) ?? 0,
            }
            row.buyPrice = quoteMarketTrade(row, 'buy', 1)
            row.sellPrice = quoteMarketTrade(row, 'sell', 1)
            return row
        }),
    }
}
