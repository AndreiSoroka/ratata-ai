import { canHuntHare } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { allowsWildlifeHostility, canTargetByFaction } from './factions'
import {
    hasDeclaredHostility,
    hasGroupHostility,
    hasPersonalHostility,
} from './personalHostility'

/** Dummies and neutral prey can be attacked without becoming enemies. */
export function canAttackCharacter(
    actor: GameCharacter,
    target: GameCharacter,
    now = Date.now()
): boolean {
    return (
        actor.trainingTarget === undefined &&
        actor.id !== target.id &&
        (target.trainingTarget !== undefined ||
            canHuntHare(actor, target) ||
            hasAttackRelationship(actor, target, now))
    )
}

export function hasAttackRelationship(
    actor: GameCharacter,
    target: GameCharacter,
    now: number
): boolean {
    if (!allowsWildlifeHostility(actor, target)) {
        return false
    }
    return (
        canTargetByFaction(actor, target, now) ||
        hasDeclaredHostility(actor, target) ||
        hasPersonalHostility(target, actor, now) ||
        hasGroupHostility(target, actor)
    )
}
