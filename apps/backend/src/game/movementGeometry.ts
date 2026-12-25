import { type Vector2, WATER_FULLNESS_RULES } from '@my-game-ratata/contracts'

import { towCart } from './cartMovement'
import { limitMovementByChains, magicRootedUntil } from './magicState'
import { distance, zeroVector } from './math'
import type { MovementContext } from './movement'
import {
    clearMovementInputHistory,
    type TimedMovementInput,
} from './movementInputHistory'
import { advancePath, movementSpeed, nextPosition } from './movementNavigation'
import { prayerMovementEffects } from './prayerAuras'
import { resolvePrayerMovement } from './prayerFearMovement'
import { boundedPursuitStep, pursuitAllowsStep } from './pursuitMovement'
import { slimeMovementMultiplier } from './slimeCombat'
import {
    hasMovementAxis,
    invalidateManualStop,
    recordManualStopStep,
    tracksManualStop,
} from './stopCorrection'
import type { StopCorrectionLeg } from './stopCorrectionGeometry'
import {
    expireTimedWalkingBoost,
    timedWalkingBudget,
} from './timedMovementBudget'
import { waterFullnessUntil } from './waterFullness'

export interface ResolvedMovement {
    traveled: number
    facing: Vector2
    dashMs: number
    forced: boolean
    halted: boolean
    clipping: { desired: Vector2; actual: Vector2 } | undefined
    continuationUntil: number | undefined
}
interface MovementStep {
    movementMs: number
    forced: Vector2 | undefined
    forcedUntil: number | undefined
    manual: TimedMovementInput | undefined
}

export function resolveMovementGeometry(
    context: MovementContext,
    step: MovementStep
): ResolvedMovement {
    const { character, now } = context
    const dashMs = dashTime(context)
    const dashUntil = character.movement.dashUntil
    const effects = prayerMovementEffects(character, now)
    const forced = step.forced !== undefined || effects.feared
    const fullnessMultiplier =
        !forced && waterFullnessUntil(character, now) !== undefined
            ? WATER_FULLNESS_RULES.movementMultiplier
            : 1
    const slow =
        effects.slowMultiplier *
        slimeMovementMultiplier(character, now) *
        fullnessMultiplier
    const result: ResolvedMovement = {
        traveled: 0,
        facing: zeroVector(),
        dashMs,
        forced,
        halted: false,
        clipping: undefined,
        continuationUntil: undefined,
    }
    const manual = step.manual ?? continuingManualInput(context)
    if (
        manual !== undefined &&
        !result.forced &&
        dashMs === 0 &&
        dashUntil <= now
    ) {
        resolveManualLegs(context, manual, slow, result)
    } else {
        resolveUntimedMovement(context, step, effects.feared, slow, result)
    }
    expireTimedWalkingBoost(character, now)
    return result
}

function resolveUntimedMovement(
    context: MovementContext,
    step: MovementStep,
    feared: boolean,
    slow: number,
    result: ResolvedMovement
): void {
    const { character, navigation, now } = context
    const { dashMs } = result
    clearMovementInputHistory(character)
    if (!result.forced && dashMs === 0 && character.hasPath()) {
        advancePath(context, step.movementMs, slow, (point, speed) => {
            const next = resolvePrayerMovement(
                character,
                point,
                distance(character.position, point),
                navigation,
                now
            )
            resolveLeg(context, next, result, speed)
            return !result.halted
        })
        if (!character.hasPath() || result.halted) {
            result.continuationUntil = now
        }
        return
    }
    const before = { ...character.position }
    const speed = movementSpeed(character, navigation) * slow
    const distanceBudget = (speed * step.movementMs) / 1000
    const next = feared
        ? before
        : step.forced === undefined
          ? nextPosition({ ...context, deltaMs: step.movementMs }, dashMs, slow)
          : context.navigation.moveWithCollision(before, step.forced)
    const desired = resolvePrayerMovement(
        character,
        next,
        distanceBudget,
        context.navigation,
        now
    )
    resolveLeg(context, desired, result, speed)
    result.continuationUntil =
        step.forced === undefined
            ? !feared && dashMs > 0
                ? character.movement.dashUntil
                : undefined
            : step.forcedUntil
}

function continuingManualInput({
    character,
    now,
    deltaMs,
}: MovementContext): TimedMovementInput | undefined {
    const axis = character.getMoveInput()
    return tracksManualStop(character) && hasMovementAxis(axis)
        ? {
              finalAxis: axis,
              segments: [
                  {
                      axis,
                      startedAt: now - Math.min(250, deltaMs),
                      endsAt: now,
                  },
              ],
          }
        : undefined
}

function resolveManualLegs(
    context: MovementContext,
    manual: TimedMovementInput,
    slow: number,
    result: ResolvedMovement
): void {
    const { character, now, navigation } = context
    const trace = tracksManualStop(character)
        ? ([] as StopCorrectionLeg[])
        : undefined
    let permitted = 0
    let lastAxis = zeroVector()
    let lastRemaining = 0
    for (const segment of manual.segments) {
        if (segment.axis.x === 0 && segment.axis.y === 0) {
            continue
        }
        if (magicRootedUntil(character, now) > now) {
            result.halted = true
            break
        }
        const speed = movementSpeed(character, navigation) * slow
        const duration = timedWalkingBudget(
            character,
            segment.startedAt,
            segment.endsAt
        )
        const amount = (speed * duration) / 1000
        let actual = 0
        const next = navigation.moveWithCollision(
            character.position,
            { x: segment.axis.x * amount, y: segment.axis.y * amount },
            trace === undefined
                ? undefined
                : (from, to) => {
                      trace.push({ from, to, at: segment.endsAt })
                      actual += distance(from, to)
                  }
        )
        const desired = resolvePrayerMovement(
            character,
            next,
            amount,
            navigation,
            now
        )
        resolveLeg(context, desired, result, speed)
        if (trace !== undefined) {
            // A constraint applied after tile collision invalidates this trace.
            if (distance(character.position, next) > 1e-8) {
                invalidateManualStop(character)
            }
            permitted += amount
            lastRemaining = Math.max(0, amount - actual)
            lastAxis = segment.axis
        }
        if (result.halted) {
            break
        }
    }
    if (result.halted) {
        clearMovementInputHistory(character)
        invalidateManualStop(character)
        result.continuationUntil = now
    } else {
        if (trace !== undefined) {
            recordManualStopStep(
                character,
                trace,
                permitted,
                lastAxis,
                lastRemaining,
                now
            )
        }
        result.continuationUntil = manual.stoppedAt
    }
}

function resolveLeg(
    context: MovementContext,
    next: Vector2,
    result: ResolvedMovement,
    speed: number
): void {
    const { character, navigation, now } = context
    const before = { ...character.position }
    const desired = boundedPursuitStep(character, before, next, now)
    const actual = limitMovementByChains(character, desired, now)
    const position =
        character.cart === undefined
            ? actual
            : towCart(
                  character,
                  character.cart,
                  navigation,
                  actual,
                  speed,
                  now,
                  (from, to) =>
                      pursuitAllowsStep(character, to, now) &&
                      distance(
                          limitMovementByChains(character, to, now, from),
                          to
                      ) <= 1e-8
              )
    character.position = position
    const traveled = distance(before, position)
    result.traveled += traveled
    if (traveled > 0) {
        result.facing = { x: position.x - before.x, y: position.y - before.y }
        recordMovementLeg(context, before, position, result.forced)
    }
    if (desired.x !== actual.x || desired.y !== actual.y) {
        result.clipping = { desired, actual }
        result.halted = true
    }
    if (desired === before && next !== before) {
        result.halted = true
    }
}

function recordMovementLeg(
    context: MovementContext,
    from: Vector2,
    to: Vector2,
    forced: boolean
): void {
    const yielding = context.idleDestination !== undefined
    const travelSteps = forced || yielding ? undefined : context.travelSteps
    if (context.onHazardMovement === undefined && travelSteps === undefined) {
        return
    }
    // Both traces refer to the same leg so stair and floor contacts share its position in the tick.
    const leg = { from, to }
    context.onHazardMovement?.(
        leg,
        yielding || (forced && context.character.combat.lunge === undefined)
    )
    travelSteps?.push(leg)
}

function dashTime({ character, now, deltaMs }: MovementContext): number {
    const state = character.movement
    return Math.max(
        0,
        Math.min(now, state.dashUntil) -
            Math.max(now - deltaMs, state.dashStartedAt)
    )
}
