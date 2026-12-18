import { THEFT_RULES, WILDERNESS_AGGRO_POLICY } from '@my-game-ratata/contracts'

import { ashTargetCastInProgress } from './abilityState'
import type { GameCharacter } from './character'
import { canAttackCharacter } from './combatTargets'
import { canWitnessCombatant } from './combatWitnesses'
import { available, cityGuard } from './crimeRules'
import { magicAttackWindingUp, magicChannelFor } from './magicState'
import type { NavigationService } from './navigation'

export interface StealthScene {
    characters: Iterable<GameCharacter>
    navigation: NavigationService
}

/** Check sight of the standing character. Hearing a point or chasing it isn't sight. */
export function canEnterStealth(
    actor: GameCharacter,
    now: number,
    scene?: StealthScene
): boolean {
    if (scene === undefined || busy(actor, now)) {
        return false
    }
    for (const observer of scene.characters) {
        if (enemySees(observer, actor, scene.navigation, now)) {
            return false
        }
    }
    return true
}

function busy(actor: GameCharacter, now: number): boolean {
    return (
        actor.stunUntil > now ||
        actor.movement.dashUntil > now ||
        actor.pendingAttack !== undefined ||
        actor.abilities.casting !== null ||
        actor.isActionLocked(now) ||
        actor.combat.defensiveStance ||
        ashTargetCastInProgress(actor) ||
        magicAttackWindingUp(actor) ||
        magicChannelFor(actor) !== undefined
    )
}

function enemySees(
    observer: GameCharacter,
    actor: GameCharacter,
    navigation: NavigationService,
    now: number
): boolean {
    return (
        available(observer) &&
        observer.locationId === actor.locationId &&
        canAttackCharacter(observer, actor, now) &&
        canWitnessCombatant(
            observer,
            actor,
            navigation,
            cityGuard(observer)
                ? THEFT_RULES.guardSightRadius
                : WILDERNESS_AGGRO_POLICY.sightRadius,
            now
        )
    )
}
