import {
    COOKING_RECIPES,
    type CookingIngredients,
    type CookingRecipeId,
    type CookingRequirement,
} from './cooking'
import type { ItemId } from './inventory'

export const OVEN_OWNER_RESERVATION_MS = 60_000
export const OVEN_QUANTITIES = [1, 2, 3] as const
export const OVEN_FUEL_WOOD = 2
export type OvenQuantity = (typeof OVEN_QUANTITIES)[number]

export function isOvenQuantity(value: unknown): value is OvenQuantity {
    return OVEN_QUANTITIES.some((quantity) => quantity === value)
}

export function ovenBatchCosts(
    recipeId: CookingRecipeId,
    quantity: OvenQuantity
): CookingIngredients & { wood: number } {
    const costs: CookingIngredients & { wood: number } = {
        wood: OVEN_FUEL_WOOD,
    }
    for (const [ingredient, amount] of Object.entries(
        COOKING_RECIPES[recipeId].ingredients
    ) as Array<[ItemId, number]>) {
        costs[ingredient] = (costs[ingredient] ?? 0) + amount * quantity
    }
    return costs
}

export type OvenClientMessage =
    | {
          type: 'oven_start'
          ovenId: string
          requestId: string
          recipeId: CookingRecipeId
          quantity?: OvenQuantity
      }
    | {
          type: 'oven_collect'
          ovenId: string
          requestId: string
          batchId: string
      }

export interface OvenCookingSnapshot {
    successChance: number
    durationMs: number
    recipes: Array<{
        recipeId: CookingRecipeId
        missingStars: CookingRequirement[]
    }>
}

export type OvenSnapshot = { cooking: OvenCookingSnapshot } & (
    | { status: 'idle' }
    | {
          status: 'working'
          batchId: string
          startedAt: number
          readyAt: number
          recipeId: CookingRecipeId
          quantity: OvenQuantity
      }
    | {
          status: 'ready'
          batchId: string
          itemId: ItemId
          quantity: number
          ownerOnlyUntil: number
          /** The viewer has reach and permission. Their bag still needs space. */
          canCollect: boolean
      }
    | { status: 'burnt'; batchId: string }
)
