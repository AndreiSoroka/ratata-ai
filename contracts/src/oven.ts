import type { CookingRecipeId, CookingRequirement } from './cooking'
import type { ItemId } from './inventory'

export const OVEN_OWNER_RESERVATION_MS = 60_000

export type OvenClientMessage =
    | {
          type: 'oven_start'
          ovenId: string
          requestId: string
          recipeId: CookingRecipeId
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
          readyAt: number
          recipeId: CookingRecipeId
      }
    | {
          status: 'ready'
          batchId: string
          itemId: ItemId
          ownerOnlyUntil: number
          /** The viewer has reach and permission. Their bag still needs space. */
          canCollect: boolean
      }
    | { status: 'burnt'; batchId: string }
)
