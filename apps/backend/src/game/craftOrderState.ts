import {
    type AdventureRecipe,
    authoredPhrase,
    type AuthoredTextKey,
    COOKING_RECIPES,
    type CookingRecipe,
    type CraftOrderSnapshot,
    type CraftOrderStatus,
    ITEM_DEFINITIONS,
    type ItemId,
    type MarketSnapshot,
    ovenBatchCosts,
    quoteMarketTrade,
    workshopFor,
    type WorkshopOffer,
} from '@my-game-ratata/contracts'

import { adventureRecipes } from './adventureResources'
import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import type { MarketResult } from './cityEconomy'
import type { CityState } from './cityEconomyStock'
import { warehouseHasMaterials } from './cityWarehouse'
import { knowsCookingRecipe } from './cookingPractice'
import { knowsHerbalism } from './herbalism'
import { addInventoryItems, type InventoryItemInstance } from './inventory'
import { resetMartyrStreak } from './martyr'
import { availableGold, availableItemQuantity } from './rewardReservations'
import { WAREHOUSE_FUEL_RESERVE } from './warehouseFuelReserve'

export type WorkshopRecipe = AdventureRecipe | CookingRecipe
const workshopRecipes = [...adventureRecipes, ...Object.values(COOKING_RECIPES)]

export interface CustomerOrder {
    id: string
    ownerId: string
    wallet: PlayerAdventure
    artisan: GameCharacter
    npcId: string
    cityId: string
    itemId: ItemId
    status: CraftOrderStatus
    fullPrice: number
    deposit: number
    remaining: number
    createdAt: number
    started: boolean
    batchId?: string
    bakingAttempts?: number
    depositRefunded?: true
    releaseAt?: number
    output?: InventoryItemInstance
}

export function startCustomerOrder(
    order: Pick<
        CustomerOrder,
        | 'id'
        | 'ownerId'
        | 'wallet'
        | 'artisan'
        | 'cityId'
        | 'itemId'
        | 'fullPrice'
        | 'createdAt'
    >
): CustomerOrder | undefined {
    const deposit = Math.ceil(order.fullPrice / 2)
    if (availableGold(order.wallet) < deposit) {
        return undefined
    }
    order.wallet.gold -= deposit
    return {
        ...order,
        npcId: order.artisan.id,
        deposit,
        remaining: order.fullPrice - deposit,
        status: 'waiting_materials',
        started: false,
    }
}
export const activeCustomerOrder = (order: CustomerOrder): boolean =>
    ['waiting_materials', 'queued', 'in_oven', 'ready'].includes(order.status)
export function orderSnapshot(order: CustomerOrder): CraftOrderSnapshot {
    return {
        id: order.id,
        npcId: order.npcId,
        itemId: order.itemId,
        label: ITEM_DEFINITIONS[order.itemId].name,
        status: order.status,
        fullPrice: order.fullPrice,
        deposit: order.deposit,
        remaining: order.remaining,
        createdAt: order.createdAt,
        ...(order.releaseAt === undefined
            ? {}
            : { releaseAt: order.releaseAt }),
        ...(order.batchId === undefined ? {} : { batchId: order.batchId }),
        ...(order.depositRefunded === true ? { depositRefunded: true } : {}),
    }
}
export function workshopRecipe(
    artisan: GameCharacter,
    itemId: ItemId
): WorkshopRecipe | undefined {
    const workshop = workshopFor(artisan.id)
    if (workshop?.items.includes(itemId) !== true) {
        return undefined
    }
    return workshopRecipes.find(
        (recipe) =>
            workshop.recipeIds.includes(recipe.id) &&
            ('ingredients' in recipe
                ? recipe.output === itemId &&
                  knowsCookingRecipe(artisan, recipe.id)
                : recipe.itemId === itemId &&
                  (recipe.id !== 'food' || knowsHerbalism(artisan)))
    )
}
export function orderRecipe(
    order: Pick<CustomerOrder, 'artisan' | 'itemId'>,
    city: CityState | undefined
): WorkshopRecipe | undefined {
    const recipe = workshopRecipe(order.artisan, order.itemId)
    if (recipe === undefined || city === undefined) {
        return undefined
    }
    if ('ingredients' in recipe) {
        return warehouseHasMaterials(
            city,
            ovenBatchCosts(recipe.id, 1),
            WAREHOUSE_FUEL_RESERVE
        )
            ? recipe
            : undefined
    }
    return Object.entries(recipe.cost).every(
        ([id, amount]) =>
            availableItemQuantity(city.inventory, id as ItemId) >= amount
    )
        ? recipe
        : undefined
}
export function orderPrice(
    market: MarketSnapshot | undefined,
    itemId: ItemId
): number | undefined {
    const row = market?.rows.find((candidate) => candidate.itemId === itemId)
    if (row === undefined) {
        return undefined
    }
    return (
        row.buyPrice ??
        quoteMarketTrade({ ...row, stock: 1 }, 'buy', 1) ??
        undefined
    )
}

export function workshopOffers(
    items: readonly ItemId[],
    market: MarketSnapshot | undefined,
    activeOrder: boolean
): WorkshopOffer[] {
    return items.flatMap((itemId) => {
        const row = market?.rows.find(
            (candidate) => candidate.itemId === itemId
        )
        const fullPrice = orderPrice(market, itemId)
        if (row === undefined || fullPrice === undefined) {
            return []
        }
        const deposit = Math.ceil(fullPrice / 2)
        return [
            {
                itemId,
                label: ITEM_DEFINITIONS[itemId].name,
                stock: row.stock,
                fullPrice,
                deposit,
                remaining: fullPrice - deposit,
                canOrder: row.stock === 0 && !activeOrder,
            },
        ]
    })
}

export function releaseCustomerOrder(
    order: CustomerOrder,
    city: CityState | undefined,
    now: number
): void {
    if (city === undefined || order.output === undefined) {
        return
    }
    // A returned real item may exceed the procurement cap; it must never disappear.
    if (!addInventoryItems(city.inventory, [order.output], Infinity)) {
        return
    }
    city.revision += 1
    city.history.push({
        at: now,
        itemId: order.output
            .itemId as import('@my-game-ratata/contracts').MarketItemId,
        quantity: 1,
        kind: 'delivery',
    })
    delete order.output
    order.status = 'released'
}

export function retryCustomerOrder(order: CustomerOrder): void {
    order.started = false
    if (order.releaseAt !== undefined) {
        order.status = 'cancelled'
    } else if (activeCustomerOrder(order)) {
        order.status = 'waiting_materials'
    }
}

export function completeCustomerOrder(
    order: CustomerOrder,
    item: InventoryItemInstance,
    city: CityState | undefined,
    now: number
): boolean {
    if (order.output !== undefined || order.itemId !== item.itemId) {
        return false
    }
    order.output = item
    order.started = false
    if (
        order.status === 'cancelled' ||
        (order.releaseAt !== undefined && now >= order.releaseAt)
    ) {
        releaseCustomerOrder(order, city, now)
    } else {
        order.status = 'ready'
    }
    return true
}

export function claimCustomerOrder(
    actor: GameCharacter,
    wallet: PlayerAdventure,
    order: CustomerOrder,
    expectedRemaining: number
): MarketResult {
    if (order.status !== 'ready' || order.output === undefined) {
        return reject('order.notReady')
    }
    if (order.remaining !== expectedRemaining) {
        return reject('order.checkBalance')
    }
    if (availableGold(wallet) < order.remaining) {
        return reject('order.balanceRequired')
    }
    if (!addInventoryItems(actor.inventory, [order.output])) {
        return reject('order.noSpace')
    }
    resetMartyrStreak(actor)
    wallet.gold -= order.remaining
    delete order.output
    order.status = 'collected'
    return ok()
}

export function reject(key: AuthoredTextKey): MarketResult {
    const { text, textMessage } = authoredPhrase(key)
    return { accepted: false, error: text, errorMessage: textMessage }
}
export function ok(): MarketResult {
    return { accepted: true, error: null }
}

export function hasActiveCustomerOrder(
    orders: Iterable<CustomerOrder>,
    ownerId: string,
    npcId: string
): boolean {
    return [...orders].some(
        (order) =>
            order.ownerId === ownerId &&
            order.npcId === npcId &&
            activeCustomerOrder(order)
    )
}

export function customerOrderFinder(orders: Map<string, CustomerOrder>) {
    return (ownerId: string, npcId: string): boolean =>
        hasActiveCustomerOrder(orders.values(), ownerId, npcId)
}
