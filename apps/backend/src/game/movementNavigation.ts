import { MOVEMENT_RULES, type Vector2 } from '@my-game-ratata/contracts'

import { cartSpeedMultiplier } from './cartMovement'
import type { GameCharacter } from './character'
import { walkingTime } from './combatMovement'
import { constellationModifiers } from './constellationModifiers'
import { effectiveMoveSpeed } from './effectiveParameters'
import { distance, moveToward } from './math'
import type { MovementContext } from './movement'
import type { NavigationService } from './navigation'
import { openPathDoor } from './worldDoors'

export function nextPosition(
    context: MovementContext,
    dashMs: number,
    slow: number
): Vector2 {
    const { character, deltaMs, navigation, now } = context
    if (dashMs > 0) {
        const step =
            (effectiveMoveSpeed(character) *
                MOVEMENT_RULES.dashSpeedMultiplier *
                slow *
                dashMs) /
            1000
        return navigation.moveWithCollision(character.position, {
            x: character.movement.dashDirection.x * step,
            y: character.movement.dashDirection.y * step,
        })
    }
    const step =
        (movementSpeed(character, navigation) *
            slow *
            walkingTime(character, now, deltaMs)) /
        1000
    const input = character.getMoveInput()
    if (input.x !== 0 || input.y !== 0) {
        return navigation.moveWithCollision(character.position, {
            x: input.x * step,
            y: input.y * step,
        })
    }
    return context.idleDestination === undefined
        ? character.position
        : moveToTarget(context, context.idleDestination, step)
}

export function movementSpeed(
    character: GameCharacter,
    navigation: NavigationService
): number {
    const multiplier =
        character.movement.mode === 'sneaking'
            ? MOVEMENT_RULES.sneakSpeedMultiplier *
              constellationModifiers(character).sneakSpeedMultiplier
            : 1
    return (
        effectiveMoveSpeed(character) *
        multiplier *
        cartSpeedMultiplier(character, navigation)
    )
}

function moveToTarget(
    { character, navigation }: MovementContext,
    target: Vector2,
    step: number
): Vector2 {
    const next = moveToward(character.position, target, step)
    const moved = navigation.moveWithCollision(character.position, {
        x: next.x - character.position.x,
        y: next.y - character.position.y,
    })
    // Collision substeps can leave a rounding error at an exact route destination.
    return distance(moved, next) < 1e-8 &&
        !navigation.isSolidTile(navigation.worldToTile(next))
        ? next
        : moved
}

/** Spend one walking budget across turns. Only resolved legs can consume a waypoint. */
export function advancePath(
    context: MovementContext,
    movementMs: number,
    slow: number,
    resolve: (next: Vector2, speed: number) => boolean
): void {
    const { character, navigation, now } = context
    let remaining = walkingTime(character, now, movementMs)
    while (remaining > 1e-8) {
        const waypoint = character.nextPathPoint()
        if (waypoint === undefined) {
            return
        }
        const before = character.position
        if (distance(before, waypoint) === 0) {
            character.completePathPoint()
            continue
        }
        // A cart may change surfaces between legs. Keep the unspent time.
        const speed = movementSpeed(character, navigation) * slow
        if (speed <= 0) {
            return
        }
        if (character.cart === undefined) {
            const opened = openPathDoor(character, navigation, waypoint, now)
            if (opened !== undefined && opened.length > 0) {
                context.onEvents?.(opened)
            }
        }
        const next = moveToTarget(context, waypoint, (speed * remaining) / 1000)
        if (
            !resolve(next, speed) ||
            distance(character.position, waypoint) >= 1e-7
        ) {
            return
        }
        character.completePathPoint()
        remaining -= (distance(before, character.position) * 1000) / speed
    }
}
