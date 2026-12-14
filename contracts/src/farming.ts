import type { FarmPlotDefinition } from './farms'

export type FarmPlotPhase = 'overgrown' | 'bare' | 'growing' | 'ripe'
export type FarmAction = 'sow' | 'harvest'

export interface FarmPlotSnapshot extends Omit<
    FarmPlotDefinition,
    'initiallyRipe' | 'initiallyOvergrown'
> {
    phase: FarmPlotPhase
    readyAt: number
    /** A bare plot reserved by a sowing action in progress. */
    sowingUntil?: number
}

export interface FarmClientMessage {
    type: 'farm_action'
    plotId: string
    action: FarmAction | 'restore'
}

export const FARM_GROW_MS = 45_000
export const FARM_RESTORE_ENERGY = 20
export const FARM_SOW_MS = 15_000
export const FARM_SOW_ENERGY = 69
export const FARM_SOW_CHARGE_INTERVAL_MS = 1_000
export const FARM_SOW_SEEDS = 1
export const FARM_HARVEST_GRAIN = 3
export const FARMING_RULES = {
    sowMs: 5_000,
    sowEnergy: 20,
    growMs: 30_000,
    harvestGrain: 8,
} as const
export const FARM_HARVEST_SEED_DROPS = [
    { quantity: 0, weight: 50 },
    { quantity: 1, weight: 30 },
    { quantity: 2, weight: 15 },
    { quantity: 3, weight: 5 },
] as const
export const FARM_ACTION_COOLDOWN_MS = 800
export const FARM_INTERACTION_RANGE = 48
