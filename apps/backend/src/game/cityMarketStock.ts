import {
    getWorldLocationDefinition,
    ITEM_DEFINITIONS,
    type ItemId,
    type MarketItemId,
    type MarketRow,
    type MarketSnapshot,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'

import {
    isCartographySupply,
    isNewCartographySupply,
} from './cartographySupplies'
import {
    CITY_COMMODITIES,
    type CityCommodityDefinition,
    type CityState,
    periodMs,
    takeQuantity,
} from './cityEconomyStock'
import { spoilExpiredItem } from './foodSpoilage'
import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
    type InventoryItemInstance,
    itemQuantity,
} from './inventory'

function isDiscardableStock(
    item: InventoryItemInstance,
    realNow: number
): boolean {
    return spoilExpiredItem(item, realNow).itemId === 'spoiled_food'
}

export function spoilCityStock(city: CityState, realNow: number): void {
    const inventory = city.inventory
    let next = 0
    for (const item of inventory) {
        const checked = spoilExpiredItem(item, realNow)
        if (checked.itemId !== 'spoiled_food') {
            inventory[next++] = checked
            continue
        }
        const at = item.expiresAt ?? realNow
        const definition = CITY_COMMODITIES.find(
            ({ itemId }) => itemId === item.itemId
        )
        if (definition !== undefined && at > realNow - periodMs) {
            city.history.push({
                at,
                itemId: definition.itemId,
                quantity: itemQuantity(item),
                kind: 'spoilage',
            })
        }
    }
    if (next !== inventory.length) {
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
        if (
            !isDiscardableStock(item, realNow) &&
            (!isCartographySupply(item.itemId) || isNewCartographySupply(item))
        ) {
            stock.set(
                item.itemId,
                (stock.get(item.itemId) ?? 0) + itemQuantity(item)
            )
        }
    }
    const delivered = new Map<MarketItemId, number>()
    const consumed = new Map<MarketItemId, number>()
    const spoiled = new Map<MarketItemId, number>()
    const historyTotals = {
        delivery: delivered,
        consumption: consumed,
        spoilage: spoiled,
    }
    for (const event of city.history) {
        const clock = event.kind === 'spoilage' ? realNow : now
        if (event.at > clock - periodMs) {
            const totals = historyTotals[event.kind]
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
                ...(definition.lotSize === undefined
                    ? {}
                    : { lotSize: definition.lotSize }),
                consumptionPer10Minutes: definition.consumption,
                buyPrice: null,
                sellPrice: null,
                deliveredLast10Minutes: delivered.get(definition.itemId) ?? 0,
                consumedLast10Minutes: consumed.get(definition.itemId) ?? 0,
                spoiledLast10Minutes: spoiled.get(definition.itemId) ?? 0,
            }
            row.buyPrice = quoteMarketTrade(row, 'buy', row.lotSize ?? 1)
            row.sellPrice = quoteMarketTrade(row, 'sell', 1)
            return row
        }),
    }
}

const periodicCommodities = CITY_COMMODITIES.filter(
    (definition) =>
        definition.consumption > 0 || definition.replenishment !== undefined
)

export function updateCityStock(
    city: CityState,
    now: number,
    realNow: number
): void {
    spoilCityStock(city, realNow)
    for (const definition of periodicCommodities) {
        replenishStock(city, definition, now)
        if (definition.consumption === 0) {
            continue
        }
        const interval = periodMs / definition.consumption
        const previous = city.lastConsumptionAt.get(definition.itemId) ?? now
        const intervals = Math.floor((now - previous) / interval)
        if (intervals <= 0) {
            continue
        }
        const count = Math.min(
            countInventoryItem(city.inventory, definition.itemId),
            intervals
        )
        if (count > 0) {
            takeQuantity(city.inventory, definition.itemId, count)
            for (let index = 1; index <= count; index += 1) {
                const at = previous + index * interval
                if (at > now - periodMs) {
                    city.history.push({
                        at,
                        itemId: definition.itemId,
                        quantity: 1,
                        kind: 'consumption',
                    })
                }
            }
            city.revision += 1
        }
        city.lastConsumptionAt.set(
            definition.itemId,
            previous + intervals * interval
        )
    }
    city.history = city.history.filter(
        (event) =>
            event.at > (event.kind === 'spoilage' ? realNow : now) - periodMs
    )
}

function replenishStock(
    city: CityState,
    definition: CityCommodityDefinition,
    now: number
): void {
    const { itemId, replenishment, target } = definition
    const previous = city.lastDeliveryAt.get(itemId)
    if (previous === undefined || replenishment === undefined) {
        return
    }
    const intervals = Math.floor((now - previous) / periodMs)
    if (intervals <= 0) {
        return
    }
    const at = previous + intervals * periodMs
    const stock = countInventoryItem(
        isCartographySupply(itemId)
            ? city.inventory.filter(isNewCartographySupply)
            : city.inventory,
        itemId
    )
    const availableSpace = target - stock
    const quantity = Math.min(availableSpace, intervals * replenishment)
    if (
        quantity > 0 &&
        !addInventoryItems(
            city.inventory,
            [createItemInstance(itemId, quantity)],
            Infinity
        )
    ) {
        return
    }
    city.lastDeliveryAt.set(itemId, at)
    if (quantity <= 0) {
        return
    }
    city.revision += 1
    const deliveredAtLastInterval =
        quantity - Math.min(availableSpace, (intervals - 1) * replenishment)
    if (deliveredAtLastInterval > 0) {
        city.history.push({
            at,
            itemId,
            kind: 'delivery',
            quantity: deliveredAtLastInterval,
        })
    }
}
