import {
    armoryItemIds,
    ARROW_BUNDLE_SIZE,
    BAKERY_MARKET_ITEMS,
    CARTOGRAPHY_SUPPLY_IDS,
    CLOTHING_ITEMS,
    clothingItemIds,
    isArrowItem,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
    type MarketItemId,
    PORTABLE_LIGHT_ITEMS,
} from '@my-game-ratata/contracts'

import { planAssetSettlement } from './assetSettlement'
import {
    cartographySupplies,
    cartographySupplyPrice,
} from './cartographySupplies'
import {
    countInventoryItem,
    createItemInstance,
    type InventoryItemInstance,
    itemQuantity,
} from './inventory'
import {
    availableInventoryQuantity,
    availableItemQuantity,
} from './rewardReservations'
import { type FieldSupplierJob, fieldSupplyItems } from './workerSupplies'
export const periodMs = 600_000
export const LOW_RESIDENT_FOOD_PORTIONS = 3
export interface CityCommodityDefinition {
    itemId: MarketItemId
    basePrice: number
    target: number
    consumption: number
    fixedPrice?: boolean
    lotSize?: number
    replenishment?: number
    startingStock?: number
}
export const BAKERY_COMMODITIES = {
    bread: { basePrice: 8, target: 24 },
    rusks: { basePrice: 6, target: 12 },
    apple_pie: { basePrice: 14, target: 6 },
    bitter_bun: { basePrice: 20, target: 6 },
    charm_bun: { basePrice: 24, target: 4 },
    road_flatbread: { basePrice: 12, target: 6 },
} as const
function equipmentOffer(itemId: MarketItemId) {
    const basePrice = ITEM_DEFINITIONS[itemId].price
    if (basePrice === undefined) {
        throw new Error(`Missing equipment price for ${itemId}`)
    }
    return { itemId, basePrice, target: 6, consumption: 0, fixedPrice: true }
}
export const CITY_COMMODITIES: readonly CityCommodityDefinition[] = [
    equipmentOffer('stone_axe'),
    {
        itemId: 'wood',
        basePrice: 4,
        target: 24,
        consumption: 2,
        startingStock: 30,
    },
    { itemId: 'brushwood', basePrice: 1, target: 12, consumption: 0.5 },
    { itemId: 'stone', basePrice: 4, target: 6, consumption: 1 },
    { itemId: 'scrap', basePrice: 3, target: 6, consumption: 1 },
    {
        itemId: 'iron_ore',
        basePrice: 2,
        target: 6,
        consumption: 0,
        startingStock: 0,
    },
    { itemId: 'fiber', basePrice: 3, target: 6, consumption: 1 },
    { itemId: 'herbs', basePrice: 1, target: 12, consumption: 2 },
    {
        itemId: 'grain',
        basePrice: 1,
        target: 66,
        consumption: 0,
        startingStock: 48,
    },
    { itemId: 'wheat_seed', basePrice: 1, target: 12, consumption: 0 },
    { itemId: 'food', basePrice: 4, target: 24, consumption: 0 },
    ...BAKERY_MARKET_ITEMS.map((itemId) => ({
        itemId,
        ...BAKERY_COMMODITIES[itemId],
        startingStock: 0,
        consumption: 0,
    })),
    { itemId: 'sapling', basePrice: 1, target: 12, consumption: 0 },
    equipmentOffer('simple_sword'),
    ...armoryItemIds.map((itemId) => {
        const offer = equipmentOffer(itemId)
        return isArrowItem(itemId)
            ? {
                  ...offer,
                  target: 24 * ARROW_BUNDLE_SIZE,
                  replenishment: 4 * ARROW_BUNDLE_SIZE,
                  lotSize: ARROW_BUNDLE_SIZE,
              }
            : { ...offer, replenishment: 1 }
    }),
    ...clothingItemIds.map((itemId) => ({
        itemId,
        basePrice: CLOTHING_ITEMS[itemId].price,
        target: 6,
        consumption: 0,
        fixedPrice: true,
        ...(itemId === 'boots' ? {} : { replenishment: 1 }),
    })),
    equipmentOffer('axe'),
    equipmentOffer('pickaxe'),
    {
        itemId: 'torch',
        basePrice: PORTABLE_LIGHT_ITEMS.torch.price,
        target: 24,
        consumption: 0,
        replenishment: 2,
        fixedPrice: true,
    },
    {
        itemId: 'lantern',
        basePrice: PORTABLE_LIGHT_ITEMS.lantern.price,
        target: 12,
        consumption: 0,
        replenishment: 1,
        fixedPrice: true,
    },
    ...CARTOGRAPHY_SUPPLY_IDS.map((itemId) => ({
        itemId,
        basePrice: cartographySupplyPrice(itemId),
        consumption: 0,
        fixedPrice: true,
        ...cartographySupplies[itemId],
    })),
]

export const CITY_FOOD_STOCK_TARGET = CITY_COMMODITIES.reduce(
    (total, { itemId, target }) =>
        isEdibleItem(itemId) ? total + target : total,
    0
)

export interface StockEvent {
    at: number
    itemId: MarketItemId
    quantity: number
    /** Spoilage uses real time. Deliveries and consumption use simulation time. */
    kind: 'delivery' | 'consumption' | 'spoilage'
}
export interface CityState {
    inventory: InventoryItemInstance[]
    lastConsumptionAt: Map<MarketItemId, number>
    lastDeliveryAt: Map<MarketItemId, number>
    revision: number
    history: StockEvent[]
}

export type CitySupplyJob = 'herbalist' | FieldSupplierJob

export function depositStockSupplies(
    source: InventoryItemInstance[],
    city: CityState,
    supplier: CitySupplyJob,
    now: number
): boolean {
    const items =
        supplier === 'herbalist'
            ? (['herbs'] as const)
            : fieldSupplyItems[supplier]
    let deposited = false
    for (const itemId of items) {
        if (depositStockSupply(source, city, itemId, now)) {
            deposited = true
        }
    }
    return deposited
}

export function depositStockSupply(
    source: InventoryItemInstance[],
    city: CityState,
    itemId: MarketItemId,
    now: number
): boolean {
    const quantity = availableItemQuantity(source, itemId)
    if (!transferQuantity(source, city.inventory, itemId, quantity, Infinity)) {
        return false
    }
    recordStockDelivery(city, itemId, quantity, now)
    return true
}

export function recordStockDelivery(
    city: CityState,
    itemId: MarketItemId,
    quantity: number,
    at: number
): void {
    city.revision += 1
    city.history.push({ at, itemId, quantity, kind: 'delivery' })
}

export function recordWarehouseDelivery(
    city: CityState,
    itemId: ItemId,
    quantity: number,
    at: number
): void {
    const definition = CITY_COMMODITIES.find((row) => row.itemId === itemId)
    if (definition !== undefined) {
        recordStockDelivery(city, definition.itemId, quantity, at)
    }
}

export function transferQuantity(
    source: InventoryItemInstance[],
    destination: InventoryItemInstance[],
    itemId: ItemId,
    quantity: number,
    capacity?: number,
    candidates: readonly InventoryItemInstance[] = source
): boolean {
    if (
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        countInventoryItem(source, itemId) < quantity
    ) {
        return false
    }
    let remaining = quantity
    const items = []
    for (const item of candidates) {
        const amount =
            item.itemId === itemId
                ? Math.min(
                      remaining,
                      availableInventoryQuantity(source, item.instanceId)
                  )
                : 0
        if (amount > 0) {
            items.push({ instanceId: item.instanceId, quantity: amount })
            remaining -= amount
        }
    }
    return (
        remaining === 0 &&
        planAssetSettlement({
            items: [
                {
                    from: source,
                    to: destination,
                    items,
                    ...(capacity === undefined ? {} : { capacity }),
                },
            ],
            gold: [],
        })?.commit() === true
    )
}

export function takeQuantity(
    inventory: InventoryItemInstance[],
    itemId: MarketItemId,
    quantity: number
): InventoryItemInstance[] {
    const output: InventoryItemInstance[] = []
    let remaining = quantity
    for (let index = 0; index < inventory.length && remaining > 0;) {
        const item = inventory[index]
        if (item === undefined) {
            break
        }
        if (item.itemId !== itemId) {
            index += 1
            continue
        }
        const amount = Math.min(remaining, itemQuantity(item))
        remaining -= amount
        if (amount === itemQuantity(item)) {
            output.push(item)
            inventory.splice(index, 1)
        } else {
            item.quantity = itemQuantity(item) - amount
            output.push(createItemInstance(itemId, amount))
            index += 1
        }
    }
    return output
}
