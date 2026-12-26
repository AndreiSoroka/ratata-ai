import { canHuntHare } from '@my-game-ratata/contracts'

import {
    ashSkeletonBond,
    ashSkeletonOrder,
    ashSkeletonOwnerId,
} from './ashSkeletonState'
import type { GameCharacter } from './character'
import { hasRetaliationRight } from './crimeRelations'
import { humanControlled } from './crimeRules'
import { hasGroupHostility, hasPersonalHostility } from './personalHostility'

export function isWildSkeleton(actor: GameCharacter): boolean {
    return (
        actor.archetype === 'skeleton' &&
        actor.faction === 'monsters' &&
        actor.trainingTarget === undefined &&
        !humanControlled(actor) &&
        ashSkeletonOwnerId(actor) === undefined
    )
}

/** Both are monsters. The pack controller decides when a wolf fights back. */
function wolfSkeletonConflict(
    actor: GameCharacter,
    target: GameCharacter
): boolean {
    return (
        (actor.archetype === 'wolf' && isWildSkeleton(target)) ||
        (target.archetype === 'wolf' && isWildSkeleton(actor))
    )
}

/** Exclude friendly fire from effects that require an opposing combatant. */
export function isHostileCombatPair(
    actor: GameCharacter,
    target: GameCharacter,
    now: number
): boolean {
    return (
        wolfSkeletonConflict(actor, target) ||
        (actor.faction !== target.faction &&
            canTargetByFaction(actor, target, now))
    )
}

/** Human attacks can hit neutral prey, including incidental contact. */
export function allowsWildlifeContact(
    actor: GameCharacter,
    target: GameCharacter
): boolean {
    return canHuntHare(actor, target) || allowsWildlifeHostility(actor, target)
}

export function allowsWildlifeHostility(
    actor: GameCharacter,
    target: GameCharacter
): boolean {
    return (
        actor.archetype !== 'hare' &&
        (target.archetype !== 'hare' ||
            actor.archetype === 'wolf' ||
            isWildSkeleton(actor))
    )
}

export function canTargetByFaction(
    actor: GameCharacter,
    target: GameCharacter,
    now = Date.now()
): boolean {
    if (
        actor.id === target.id ||
        !allowsWildlifeHostility(actor, target) ||
        ashSkeletonBond(actor)?.owner === target ||
        ashSkeletonBond(target)?.owner === actor
    ) {
        return false
    }

    if (
        hasRetaliationRight(actor, target, now) ||
        hasPersonalHostility(actor, target, now) ||
        hasGroupHostility(actor, target)
    ) {
        return true
    }
    return wolfSkeletonConflict(actor, target) || factionEnemy(actor, target)
}

/** Practice and objective credit come only from intrinsic opposing allegiances. */
export function isPveOpponent(
    actor: GameCharacter,
    target: GameCharacter
): boolean {
    return (
        actor !== target &&
        allowsWildlifeHostility(actor, target) &&
        (wolfSkeletonConflict(actor, target) ||
            (combatFaction(actor) !== combatFaction(target) &&
                factionEnemy(actor, target)))
    )
}

function factionEnemy(actor: GameCharacter, target: GameCharacter): boolean {
    if (actor.archetype === 'skeleton' && target.creatureType === 'ooze') {
        return (
            ashSkeletonOrder(actor)?.kind === 'hunt_slimes' &&
            target.faction === 'monsters'
        )
    }
    if (hasAshAffinity(actor, target) || hasAshAffinity(target, actor)) {
        return false
    }

    const faction = combatFaction(actor)
    if (faction === combatFaction(target)) {
        return false
    }

    return target.reputationWith(faction) <= 0
}

function hasAshAffinity(actor: GameCharacter, target: GameCharacter): boolean {
    return (
        target.creatureType === 'undead' &&
        (actor.ashPact ||
            ashSkeletonBond(actor)?.owner.ashPact === true ||
            ashSkeletonOrder(actor)?.ownerAshPact === true)
    )
}

export function combatFaction(actor: GameCharacter) {
    return (
        ashSkeletonBond(actor)?.owner.faction ??
        ashSkeletonOrder(actor)?.ownerFaction ??
        actor.faction
    )
}
