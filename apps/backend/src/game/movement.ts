import { type GameEventPayload, type Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    type EnergyRecoveryRate,
    regenerateCharacter,
} from './characterRecovery'
import { delayRecovery } from './characterResourceActions'
import {
    interruptSniperOnMove,
    markArrowWalking,
    quickShotBlocksMovement,
} from './combatArchery'
import { canWalkDuringPrayer, lungeDisplacement } from './combatMovement'
import { clearCombatTransient } from './combatState'
import { wearWalkingEquipment } from './itemDurability'
import { haltMagicMovement } from './magicMovement'
import { recordChainsClipping } from './magicPractice'
import { zeroVector } from './math'
import { cancelMovementMode } from './movementActions'
import {
    type ResolvedMovement,
    resolveMovementGeometry,
} from './movementGeometry'
import {
    clearMovementInputHistory,
    consumeMovementInputHistory,
    type TimedMovementInput,
} from './movementInputHistory'
import { type MovementNoise, movementNoise } from './movementNoise'
import type { NavigationService } from './navigation'
import { markPositionDiscontinuity } from './positionDiscontinuity'
import { prayerMovementEffects } from './prayerAuras'
import { confirmResourceSpend } from './resourcePractice'
import { invalidateManualStop } from './stopCorrection'
import { timedWalkingBudget } from './timedMovementBudget'
import { parkCart } from './worldCart'

export interface MovementLeg {
    from: Vector2
    to: Vector2
}

export interface MovementContext {
    character: GameCharacter
    deltaMs: number
    navigation: NavigationService
    now: number
    idleDestination?: Vector2
    onNoise?: (noise: MovementNoise) => void
    onOrdinaryWalk?: (before: Vector2) => void
    onEvents?: (events: GameEventPayload[]) => void
    onEnergyRegen?: (rate: EnergyRecoveryRate) => void
    travelSteps?: MovementLeg[] | undefined
    onHazardMovement?: ((leg: MovementLeg, forced: boolean) => void) | undefined
    /** Presentation metadata only; it cannot change resolved movement. */
    onMotionResolved?: (
        sample: Readonly<{ continuationUntil?: number }>
    ) => void
}

export function advanceCharacter(
    context: MovementContext
): GameEventPayload | undefined {
    const { character, deltaMs, now } = context
    const manual = consumeMovementInputHistory(character, now, deltaMs)
    const wasAlive = character.alive
    if (!wasAlive || character.tags.has('offline')) {
        parkCart(character)
    }
    character.tickTimedState(now)
    if (!wasAlive && character.alive) {
        clearMovementInputHistory(character)
        return { actorId: character.id, kind: 'respawn' }
    }
    if (haltMovement(context)) {
        return undefined
    }
    const feared = prayerMovementEffects(character, now).feared
    if (feared) {
        parkCart(character)
        clearCombatTransient(character, now)
        character.clearPendingAttackHit()
    }
    if (character.combat.defensiveStance) {
        clearMovementInputHistory(character)
        invalidateManualStop(character)
        character.velocity = zeroVector()
        character.movement.dashUntil = 0
        applyMovementRegen(context, false, false)
        return undefined
    }
    interruptSniperOnMove(character, now, context.onEvents)
    const forcedUntil = character.combat.lunge?.endsAt
    const forced = lungeDisplacement(character, now, deltaMs)
    if (forced !== undefined) {
        parkCart(character)
        moveCharacter(context, deltaMs, forced, forcedUntil)
        return undefined
    }
    if (combatBlocksMovement(character, now, feared)) {
        clearMovementInputHistory(character)
        invalidateManualStop(character)
        character.velocity = zeroVector()
        character.movement.dashUntil = 0
        applyMovementRegen(context, false, true)
        return undefined
    }
    moveCharacter(
        context,
        feared ? deltaMs : timedWalkingBudget(character, now - deltaMs, now),
        undefined,
        undefined,
        manual
    )
    return undefined
}

function haltMovement(context: MovementContext): boolean {
    const { character, now } = context
    if (cannotMove(character, now)) {
        clearMovementInputHistory(character)
        invalidateManualStop(character)
        character.velocity = zeroVector()
        cancelMovementMode(character)
        return true
    }
    if (haltMagicMovement(character, now, context.onEvents)) {
        clearMovementInputHistory(character)
        invalidateManualStop(character)
        applyMovementRegen(context, false, !character.combat.defensiveStance)
        return true
    }
    return false
}

function cannotMove(character: GameCharacter, now: number): boolean {
    return (
        !character.alive ||
        character.tags.has('offline') ||
        character.stunUntil > now
    )
}

function applyMovementRegen(
    context: MovementContext,
    moving: boolean,
    energyAllowed: boolean,
    walking = false
): void {
    const { character, deltaMs, now, onEvents, onEnergyRegen } = context
    const events = regenerateCharacter(
        character,
        deltaMs,
        moving,
        energyAllowed,
        now,
        walking,
        onEnergyRegen
    )
    onEvents?.(events)
}

function moveCharacter(
    context: MovementContext,
    movementMs = context.deltaMs,
    forced?: Vector2,
    forcedUntil?: number,
    manual?: TimedMovementInput
): void {
    const { character, deltaMs, now, navigation } = context
    const before = { ...character.position }
    const resolved = resolveMovementGeometry(context, {
        movementMs,
        forced,
        forcedUntil,
        manual,
    })
    const { traveled, dashMs, clipping } = resolved
    recordDashStep(character, resolved, now)
    const moving = traveled > 0
    reportForcedMovement(character, resolved.forced || dashMs > 0, moving, now)
    const walking = isOrdinaryWalk(character, moving, dashMs, resolved.forced)
    markArrowWalking(character, walking)
    wearWalkingEquipment(character, traveled, walking)
    character.velocity = {
        x: character.position.x - before.x,
        y: character.position.y - before.y,
    }
    character.updateFacing(resolved.facing)
    reportMotion(context, moving, resolved.continuationUntil)
    const noise = movementNoise(
        character,
        navigation,
        traveled,
        dashMs > 0,
        now
    )
    if (noise !== undefined) {
        context.onNoise?.(noise)
    }
    character.updateMovementAnimation(moving, now)
    const events =
        clipping === undefined
            ? []
            : recordChainsClipping(
                  character,
                  clipping.desired,
                  clipping.actual,
                  now
              )
    events.push(
        ...regenerateCharacter(
            character,
            deltaMs,
            moving,
            !moving || (dashMs === 0 && character.cart === undefined),
            now,
            walking,
            context.onEnergyRegen
        )
    )
    context.onEvents?.(events)
    if (now >= character.movement.dashUntil) {
        character.movement.dashUntil = 0
    }
    reportOrdinaryWalk(context, walking, before)
}

function recordDashStep(
    character: GameCharacter,
    { dashMs, traveled, forced }: ResolvedMovement,
    now: number
): void {
    if (dashMs <= 0 || traveled <= 0 || forced) {
        return
    }
    delayRecovery(
        character,
        'energy',
        Math.min(now, character.movement.dashUntil)
    )
    confirmResourceSpend(character.movement.dashResourceSpend)
    delete character.movement.dashResourceSpend
}

function reportOrdinaryWalk(
    context: MovementContext,
    walking: boolean,
    before: Vector2
): void {
    if (
        context.onOrdinaryWalk !== undefined &&
        walking &&
        context.idleDestination === undefined &&
        !prayerMovementEffects(context.character, context.now).feared
    ) {
        context.onOrdinaryWalk(before)
    }
}

function reportForcedMovement(
    character: GameCharacter,
    forced: boolean,
    moving: boolean,
    now: number
): void {
    if (forced || character.movement.dashUntil > now) {
        if (moving) {
            markPositionDiscontinuity(character)
        } else {
            invalidateManualStop(character)
        }
    }
}

function isOrdinaryWalk(
    character: GameCharacter,
    moving: boolean,
    dashMs: number,
    forced: boolean
): boolean {
    return (
        moving &&
        !forced &&
        dashMs === 0 &&
        character.movement.mode === 'walking'
    )
}

function combatBlocksMovement(
    character: GameCharacter,
    now: number,
    feared: boolean
): boolean {
    return (
        quickShotBlocksMovement(character) ||
        (character.isActionLocked(now) &&
            !feared &&
            !canWalkDuringPrayer(character))
    )
}

function reportMotion(
    context: MovementContext,
    moving: boolean,
    continuationUntil: number | undefined
): void {
    context.onMotionResolved?.(
        moving && continuationUntil !== undefined ? { continuationUntil } : {}
    )
}
