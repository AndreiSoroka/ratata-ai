import {
    type AttackAbilityId,
    isArrowAbility,
    QUICK_SHOT_RULES,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { equipmentChangeFor } from './equipmentChange'
import { magicBlocksMovement } from './magicState'
import { hasMovementAxis } from './stopCorrection'

export function isActionLocked(actor: GameCharacter, now: number): boolean {
    return (
        actor.actionLockUntil > now || equipmentChangeFor(actor) !== undefined
    )
}

export function canWalkDuringPrayer(actor: GameCharacter): boolean {
    const cast = actor.abilities.casting
    return (
        cast?.mode === 'prayer' &&
        cast.walkWhileCasting === true &&
        actor.actionLockUntil <= cast.completesAt
    )
}

/** A release due this tick still belongs to the map where it began. */
export function sparkBlocksTravel(actor: GameCharacter): boolean {
    return actor.pendingAttack?.sparkPath !== undefined
}

export function movementInputLocked(actor: GameCharacter): boolean {
    return (
        actor.alive &&
        (actor.combat.defensiveStance ||
            actor.abilities.casting?.mother?.lastLight === true)
    )
}

export function manualMovementPreemptsAttack(actor: GameCharacter): boolean {
    return (
        actor.config.basicAttackKind === 'melee' &&
        hasMovementAxis(actor.getMoveInput())
    )
}

export function attackAbilityMovementBlocked(
    actor: GameCharacter,
    id: AttackAbilityId,
    now: number
): boolean {
    return (
        ((isArrowAbility(id) || id === 'spark') &&
            actor.movement.dashUntil > now) ||
        (id === 'lunge' && magicBlocksMovement(actor, now))
    )
}

/** Paid lunges advance through the same collision resolver as ordinary intentions. */
export function lungeDisplacement(
    actor: GameCharacter,
    now: number,
    deltaMs: number
): Vector2 | undefined {
    const lunge = actor.combat.lunge
    if (lunge === undefined) {
        return undefined
    }
    const elapsed = Math.max(
        0,
        Math.min(now, lunge.endsAt) - Math.max(now - deltaMs, lunge.startedAt)
    )
    const amount = Math.min(
        lunge.distance - lunge.moved,
        (lunge.distance * elapsed) / (lunge.endsAt - lunge.startedAt)
    )
    lunge.moved += amount
    if (now >= lunge.endsAt) {
        delete actor.combat.lunge
    }
    return { x: lunge.direction.x * amount, y: lunge.direction.y * amount }
}
/** Time-weighted displacement budget preserves the exact phase boundary even on a late tick. */
export function combatMovementTime(
    actor: GameCharacter,
    now: number,
    deltaMs: number
): number {
    const action = actor.combat.action
    const start = now - deltaMs
    if (
        action?.abilityId === 'shot' &&
        action.movementAt === action.startedAt
    ) {
        const drawn = slowedTime(
            actor,
            Math.max(start, action.startedAt),
            Math.min(now, action.hitAt)
        )
        return (
            slowedTime(actor, start, now) -
            drawn * (1 - QUICK_SHOT_RULES.movingSpeedFraction)
        )
    }
    const movementAt =
        action?.movementAt ??
        (canWalkDuringPrayer(actor) ? 0 : actor.actionLockUntil)
    return slowedTime(actor, Math.max(start, movementAt), now)
}

function slowedTime(actor: GameCharacter, start: number, end: number): number {
    if (start >= end) {
        return 0
    }
    const slowUntil = actor.combat.slowMovementUntil ?? 0
    const slow = Math.max(0, Math.min(end, slowUntil) - start)
    return end - start - slow * (1 - (actor.combat.movementFraction ?? 1))
}
