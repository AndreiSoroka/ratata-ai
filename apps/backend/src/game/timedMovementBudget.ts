import { QUICK_SHOT_RULES } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { combatMovementTime } from './combatMovement'

/** Intersect the actual time windows before weighting the boosted part of a step. */
export function timedWalkingBudget(
    actor: GameCharacter,
    start: number,
    end: number
): number {
    const duration = combatMovementTime(actor, end, end - start)
    const boost = actor.combat.arrowStep
    if (boost === undefined || actor.movement.mode !== 'walking') {
        return duration
    }
    const from = Math.max(start, boost.until - QUICK_SHOT_RULES.stepBonusMs)
    const to = Math.min(end, boost.until)
    if (to <= from) {
        return duration
    }
    const boosted = combatMovementTime(actor, to, to - from)
    return duration + boosted * (boost.multiplier - 1)
}

export function expireTimedWalkingBoost(
    actor: GameCharacter,
    now: number
): void {
    const boost = actor.combat.arrowStep
    if (
        boost !== undefined &&
        actor.movement.mode === 'walking' &&
        now >= boost.until
    ) {
        delete actor.combat.arrowStep
    }
}
