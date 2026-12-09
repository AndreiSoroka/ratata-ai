import {
    FARM_GROW_MS,
    FARM_HARVEST_GRAIN,
    FARM_SOW_ENERGY,
    FARM_SOW_MS,
    FARMING_RULES,
    HUMAN_BASE_RESOURCES,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasStar } from './constellationActivity'
import { FARMING_STARS } from './constellationFarming'
import { effectiveWorkEnergy } from './effectiveParameters'

export const sowEnergyScale = 1_000

export function farmSowEnergy(actor: GameCharacter): number {
    return farmSowEnergyUnits(actor) / sowEnergyScale
}

export function farmSowEnergyUnits(actor: GameCharacter): number {
    const standardCost = Math.min(
        FARM_SOW_ENERGY,
        (actor.config.resources.maxEnergy / HUMAN_BASE_RESOURCES.energy) *
            FARM_SOW_ENERGY
    )
    const cost = hasStar(actor, FARMING_STARS.thriftySowing)
        ? FARMING_RULES.sowEnergy
        : standardCost
    return Math.round(effectiveWorkEnergy(actor, cost) * sowEnergyScale)
}

export function farmSowDuration(actor: GameCharacter): number {
    return hasStar(actor, FARMING_STARS.measuredSowing)
        ? FARMING_RULES.sowMs
        : FARM_SOW_MS
}

export function farmGrowthDuration(actor: GameCharacter): number {
    return hasStar(actor, FARMING_STARS.quickSprout)
        ? FARMING_RULES.growMs
        : FARM_GROW_MS
}

export function farmHarvestGrain(actor: GameCharacter): number {
    return hasStar(actor, FARMING_STARS.fullSheaf)
        ? FARMING_RULES.harvestGrain
        : FARM_HARVEST_GRAIN
}
