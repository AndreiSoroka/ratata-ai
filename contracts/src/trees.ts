import type { ItemId } from './inventory'

export type TreeProfile = 'forest' | 'apple' | 'pine'

/** Hand picking is independent of the side drop for a completed log. */
export const APPLE_HARVEST = {
    min: 1,
    onePercent: 85,
    twoPercent: 12,
    max: 3,
    energy: 1,
    durationMs: 800,
    regrowMs: 10 * 60_000,
} as const

export interface TreeSideDrop {
    readonly itemId: ItemId
    readonly chance: number
    readonly quantity: number
}

export interface TreeProfileDefinition {
    readonly sideDrops: readonly TreeSideDrop[]
}

/** One roll per entry after a successful wood harvest, including the final cut. */
export const TREE_PROFILES: Readonly<
    Record<TreeProfile, TreeProfileDefinition>
> = {
    forest: { sideDrops: [] },
    apple: { sideDrops: [{ itemId: 'food', chance: 0.2, quantity: 1 }] },
    pine: { sideDrops: [] },
}
