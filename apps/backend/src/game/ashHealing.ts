import {
    ASH_RULES,
    ASH_SKELETON_HEAL_TIERS,
    ashHealingTransfersHp,
    type PrayerActionId,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { ashParameters } from './constellationModifiers'
import { withAmuletChance } from './deities'

export function canOfferAshHealingHp(actor: GameCharacter): boolean {
    return actor.hp > ASH_RULES.skeletonHealHpFloor
}

export function ashHealNeedsHp(
    actor: GameCharacter,
    target: GameCharacter,
    abilityId: PrayerActionId
): boolean {
    return (
        abilityId === 'pray_grave' &&
        ashHealingTransfersHp(actor, target) &&
        !canOfferAshHealingHp(actor)
    )
}

/** Reuse the cast's existing sample for success and the stronger exchange. */
export function ashHealingRatio(
    actor: GameCharacter,
    roll: number
): number | undefined {
    const tier = ASH_SKELETON_HEAL_TIERS[ashParameters(actor).skeletonHealTier]
    if (roll >= withAmuletChance(actor, 'grave', tier.successChance)) {
        return undefined
    }
    return roll < tier.bonusChance ? tier.bonusRatio : tier.ratio
}

/** Spend only HP that can produce healing. Treat it as a resource cost. */
export function buyAshHealing(
    actor: GameCharacter,
    missing: number,
    ratio: number
): number {
    const before = actor.hp
    const available = Math.max(0, before - ASH_RULES.skeletonHealHpFloor)
    const cost = Math.min(available, missing / ratio)
    if (cost <= 0) {
        return 0
    }
    actor.hp = Math.max(ASH_RULES.skeletonHealHpFloor, before - cost)
    const untrainable = Math.min(
        actor.abilities.untrainableHpDamage,
        Math.max(0, actor.maxHp - before)
    )
    actor.abilities.untrainableHpDamage = untrainable + (before - actor.hp)
    return Math.min(missing, cost * ratio)
}
