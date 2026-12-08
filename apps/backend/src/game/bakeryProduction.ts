import {
    BAKER_NPC_ID,
    type CookingRecipeId,
    isBakeryMarketItem,
    OVEN_QUANTITIES,
    ovenBatchCosts,
    type OvenQuantity,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    BAKERY_COMMODITIES,
    CITY_FOOD_STOCK_TARGET,
    type CityState,
    recordStockDelivery,
} from './cityEconomyStock'
import { foodStock } from './cityFoodStock'
import { warehouseHasMaterials } from './cityWarehouse'
import { knowsCookingRecipe } from './cookingPractice'
import type { CustomerOrders } from './customerOrders'
import { addInventoryItems, type InventoryCosts } from './inventory'
import type { NavigationService } from './navigation'
import type { OvenService } from './ovenService'
import { availableItemQuantity } from './rewardReservations'
import { WAREHOUSE_FUEL_RESERVE } from './warehouseFuelReserve'
import type { WorldObjectDefinition } from './worldObjectData'

interface BakeryJob {
    recipeId: CookingRecipeId
    quantity: OvenQuantity
    reserve: InventoryCosts
    customerOrderId?: string
}

export const CITY_BREAD_PORTIONS_PER_BAKE = 3
const breadBakeIntervalMs = 75_000
const breadReserve = { ...WAREHOUSE_FUEL_RESERVE, grain: 1 }

export class BakeryProduction {
    private batchId: string | undefined
    private nextBreadAt = 0

    public constructor(
        private readonly getCity: (id: string) => CityState | undefined,
        private readonly consume: (
            cityId: string,
            costs: InventoryCosts,
            now: number,
            reserve: InventoryCosts
        ) => boolean,
        private readonly customers: CustomerOrders
    ) {}

    public has(actorId: string): boolean {
        return actorId === BAKER_NPC_ID && this.batchId !== undefined
    }

    public available(
        actor: GameCharacter,
        now: number,
        allowCustomerOrders = true
    ): boolean {
        return this.next(actor, now, allowCustomerOrders) !== undefined
    }

    public start(
        actor: GameCharacter,
        oven: OvenService,
        site: WorldObjectDefinition,
        navigation: NavigationService,
        now: number,
        allowCustomerOrders = true
    ): boolean {
        const order = this.next(actor, now, allowCustomerOrders)
        const city = this.getCity(site.locationId)
        if (
            order === undefined ||
            city === undefined ||
            site.locationId !== actor.spawnLocationId ||
            site.id !== `${site.locationId}:oven:bakery`
        ) {
            return false
        }
        const batchId = oven.startBaker(
            actor,
            site,
            order.recipeId,
            order.quantity,
            navigation,
            now,
            (cost) => this.consume(site.locationId, cost, now, order.reserve),
            (id, items, completedAt) => {
                if (this.batchId !== id) {
                    return
                }
                this.batchId = undefined
                if (
                    order.customerOrderId !== undefined &&
                    this.customers.resolveBaking(
                        order.customerOrderId,
                        id,
                        items[0],
                        completedAt
                    )
                ) {
                    return
                }
                const itemId = items[0]?.itemId
                if (
                    itemId !== undefined &&
                    isBakeryMarketItem(itemId) &&
                    addInventoryItems(city.inventory, items, Infinity)
                ) {
                    recordStockDelivery(city, itemId, items.length, completedAt)
                }
            }
        )
        if (batchId === undefined) {
            return false
        }
        this.batchId = batchId
        if (order.customerOrderId !== undefined) {
            this.customers.startedBaking(order.customerOrderId, batchId)
        } else if (order.recipeId === 'bread') {
            this.nextBreadAt = now + breadBakeIntervalMs
        }
        return true
    }

    private next(
        actor: GameCharacter,
        now: number,
        allowCustomerOrders: boolean
    ): BakeryJob | undefined {
        if (actor.id !== BAKER_NPC_ID || this.has(actor.id)) {
            return undefined
        }
        const paid = allowCustomerOrders
            ? this.customers.next(actor.id)
            : undefined
        if (paid !== undefined && 'ingredients' in paid.recipe) {
            return {
                recipeId: paid.recipe.id,
                quantity: 1,
                reserve: WAREHOUSE_FUEL_RESERVE,
                customerOrderId: paid.id,
            }
        }
        const city = this.getCity(actor.spawnLocationId)
        return city === undefined
            ? undefined
            : stockJob(actor, city, now >= this.nextBreadAt)
    }
}

function stockJob(
    actor: GameCharacter,
    city: CityState,
    breadDue: boolean
): BakeryJob | undefined {
    if (foodStock(city.inventory) >= CITY_FOOD_STOCK_TARGET) {
        return undefined
    }
    const breadTarget = BAKERY_COMMODITIES.bread.target
    const bread = availableItemQuantity(city.inventory, 'bread')
    if (bread > breadTarget) {
        return bakeryStockJob(
            actor,
            city,
            'rusks',
            BAKERY_COMMODITIES.rusks.target -
                availableItemQuantity(city.inventory, 'rusks'),
            { ...WAREHOUSE_FUEL_RESERVE, bread: breadTarget }
        )
    }
    return bread < breadTarget && breadDue
        ? bakeryStockJob(
              actor,
              city,
              'bread',
              CITY_BREAD_PORTIONS_PER_BAKE,
              breadReserve
          )
        : undefined
}

function bakeryStockJob(
    actor: GameCharacter,
    city: CityState,
    recipeId: CookingRecipeId,
    deficit: number,
    reserve: InventoryCosts
): BakeryJob | undefined {
    if (!knowsCookingRecipe(actor, recipeId)) {
        return undefined
    }
    const quantity = [...OVEN_QUANTITIES]
        .reverse()
        .find(
            (candidate) =>
                candidate <= deficit &&
                warehouseHasMaterials(
                    city,
                    ovenBatchCosts(recipeId, candidate),
                    reserve
                )
        )
    return quantity === undefined ? undefined : { recipeId, quantity, reserve }
}
