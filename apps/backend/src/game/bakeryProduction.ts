import {
    BAKER_NPC_ID,
    BAKERY_MARKET_ITEMS,
    type CookingRecipe,
    isBakeryMarketItem,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    bakeryStockLimit,
    type CityState,
    recordStockDelivery,
} from './cityEconomyStock'
import { orderRecipe } from './craftOrderState'
import type { CustomerOrders } from './customerOrders'
import {
    addInventoryItems,
    countInventoryItem,
    type InventoryCosts,
} from './inventory'
import type { NavigationService } from './navigation'
import type { OvenService } from './ovenService'
import type { WorldObjectDefinition } from './worldObjectData'

interface BakeryJob {
    recipe: CookingRecipe
    customerOrderId?: string
}

export class BakeryProduction {
    private batchId: string | undefined

    public constructor(
        private readonly getCity: (id: string) => CityState | undefined,
        private readonly consume: (
            cityId: string,
            costs: InventoryCosts,
            now: number
        ) => boolean,
        private readonly customers: CustomerOrders
    ) {}

    public has(actorId: string): boolean {
        return actorId === BAKER_NPC_ID && this.batchId !== undefined
    }

    public available(actor: GameCharacter): boolean {
        return this.next(actor) !== undefined
    }

    public start(
        actor: GameCharacter,
        oven: OvenService,
        site: WorldObjectDefinition,
        navigation: NavigationService,
        now: number
    ): boolean {
        const order = this.next(actor)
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
            order.recipe.id,
            navigation,
            now,
            (cost) => this.consume(site.locationId, cost, now),
            (id, item, completedAt) => {
                if (this.batchId !== id) {
                    return
                }
                this.batchId = undefined
                if (
                    order.customerOrderId !== undefined &&
                    this.customers.resolveBaking(
                        order.customerOrderId,
                        id,
                        item,
                        completedAt
                    )
                ) {
                    return
                }
                if (
                    item !== undefined &&
                    isBakeryMarketItem(item.itemId) &&
                    addInventoryItems(city.inventory, [item], Infinity)
                ) {
                    recordStockDelivery(city, item.itemId, 1, completedAt)
                }
            }
        )
        if (batchId === undefined) {
            return false
        }
        this.batchId = batchId
        if (order.customerOrderId !== undefined) {
            this.customers.startedBaking(order.customerOrderId, batchId)
        }
        return true
    }

    private next(actor: GameCharacter): BakeryJob | undefined {
        if (actor.id !== BAKER_NPC_ID || this.has(actor.id)) {
            return undefined
        }
        const paid = this.customers.next(actor.id)
        if (paid !== undefined && 'ingredients' in paid.recipe) {
            return { recipe: paid.recipe, customerOrderId: paid.id }
        }
        const city = this.getCity(actor.spawnLocationId)
        const recipe = city === undefined ? undefined : stockRecipe(actor, city)
        return recipe === undefined ? undefined : { recipe }
    }
}

function stockRecipe(
    actor: GameCharacter,
    city: CityState
): CookingRecipe | undefined {
    const rows = BAKERY_MARKET_ITEMS.map((itemId) => ({
        itemId,
        stock: countInventoryItem(city.inventory, itemId),
    }))
    if (
        rows.reduce((quantity, row) => quantity + row.stock, 0) >=
        bakeryStockLimit
    ) {
        return undefined
    }
    const hasSpareBread = countInventoryItem(city.inventory, 'bread') > 1
    for (const { itemId } of rows.sort((a, b) => a.stock - b.stock)) {
        if (itemId === 'rusks' && !hasSpareBread) {
            continue
        }
        const recipe = orderRecipe({ artisan: actor, itemId }, city)
        if (recipe !== undefined && 'ingredients' in recipe) {
            return recipe
        }
    }
    return undefined
}
