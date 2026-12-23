import {
    CARTOGRAPHY_SUPPLY_IDS,
    type CartographyOrderWait,
    type ItemId,
    type MarketItemId,
} from '@my-game-ratata/contracts'

import {
    type CartographySupplyCost,
    evaluateCartographySupplies,
    isNewCartographySupply,
} from './cartographySupplies'
import {
    CITY_COMMODITIES,
    type CityState,
    depositStockSupply,
    recordStockDelivery,
    recordWarehouseDelivery,
    transferQuantity,
} from './cityEconomyStock'
import {
    consumeInventoryItems,
    countInventoryItem,
    type InventoryCosts,
    type InventoryItemInstance,
} from './inventory'
import { availableItemQuantity } from './rewardReservations'

const stoneCapacity =
    (CITY_COMMODITIES.find(({ itemId }) => itemId === 'stone')?.target ?? 0) * 2

export function cityWarehouseAccess(
    cityFor: (id: string) => CityState | undefined
) {
    const hasMaterials = (
        cityId: string,
        costs: InventoryCosts,
        reserve: InventoryCosts = {}
    ) => warehouseHasMaterials(cityFor(cityId), costs, reserve)

    return {
        hasMaterials,
        consumeCartographyMaterials: (
            cityId: string,
            costs: CartographySupplyCost,
            now: number
        ) => consumeCartographyMaterials(cityFor(cityId), costs, now),
        stoneSpace: (cityId: string) => stoneSpace(cityFor(cityId)),
        depositStone: (
            cityId: string,
            source: InventoryItemInstance[],
            now: number
        ) => depositStone(cityFor(cityId), source, now),
        consumeMaterials: (
            cityId: string,
            costs: InventoryCosts,
            now: number,
            reserve?: InventoryCosts
        ): boolean => {
            const city = cityFor(cityId)
            if (
                city === undefined ||
                !warehouseHasMaterials(city, costs, reserve ?? {}) ||
                !consumeInventoryItems(city.inventory, costs)
            ) {
                return false
            }
            city.revision += 1
            for (const { itemId } of CITY_COMMODITIES) {
                const quantity = costs[itemId] ?? 0
                if (quantity > 0) {
                    city.history.push({
                        at: now,
                        itemId,
                        quantity,
                        kind: 'consumption',
                    })
                }
            }
            return true
        },
        depositMaterials: (
            cityId: string,
            source: InventoryItemInstance[],
            itemId: MarketItemId,
            now: number
        ): boolean => {
            const city = cityFor(cityId)
            return (
                city !== undefined &&
                depositStockSupply(source, city, itemId, now)
            )
        },
        recordDelivery: (
            cityId: string,
            itemId: ItemId,
            quantity: number,
            now: number
        ): void => {
            const city = cityFor(cityId)
            if (city !== undefined) {
                recordWarehouseDelivery(city, itemId, quantity, now)
            }
        },
    }
}

function consumeCartographyMaterials(
    city: CityState | undefined,
    costs: CartographySupplyCost,
    now: number
): { consumed: true } | { waiting: CartographyOrderWait } {
    if (city === undefined) {
        return { waiting: { reason: 'warehouse_unavailable' } }
    }
    const result = evaluateCartographySupplies(city.inventory, costs)
    if (result === undefined) {
        return { waiting: { reason: 'warehouse_unavailable' } }
    }
    if ('missing' in result) {
        const missing = CARTOGRAPHY_SUPPLY_IDS.flatMap((itemId) => {
            const quantity = result.missing.get(itemId) ?? 0
            return quantity > 0 ? [{ itemId, quantity }] : []
        })
        return { waiting: { reason: 'missing_supplies', missing } }
    }
    const plan = result.inventory
    const before = city.inventory.filter(isNewCartographySupply)
    const after = plan.filter(isNewCartographySupply)
    city.inventory.splice(0, city.inventory.length, ...plan)
    city.revision += 1
    for (const itemId of CARTOGRAPHY_SUPPLY_IDS) {
        const quantity =
            countInventoryItem(before, itemId) -
            countInventoryItem(after, itemId)
        if (quantity > 0) {
            city.history.push({
                at: now,
                itemId,
                quantity,
                kind: 'consumption',
            })
        }
    }
    return { consumed: true }
}

export function warehouseHasMaterials(
    city: CityState | undefined,
    costs: InventoryCosts,
    reserve: InventoryCosts
): boolean {
    return (
        city !== undefined &&
        Object.entries(costs).every(([key, cost]) => {
            const itemId = key as ItemId
            return (
                availableItemQuantity(city.inventory, itemId) >=
                cost + (reserve[itemId] ?? 0)
            )
        })
    )
}

function stoneSpace(city: CityState | undefined): number {
    return city === undefined
        ? 0
        : Math.max(
              0,
              stoneCapacity - countInventoryItem(city.inventory, 'stone')
          )
}

function depositStone(
    city: CityState | undefined,
    source: InventoryItemInstance[],
    now: number
): boolean {
    const quantity = Math.min(
        stoneSpace(city),
        availableItemQuantity(source, 'stone')
    )
    if (
        city === undefined ||
        !transferQuantity(source, city.inventory, 'stone', quantity, Infinity)
    ) {
        return false
    }
    recordStockDelivery(city, 'stone', quantity, now)
    return true
}
