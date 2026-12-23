import {
    forwardShot,
    type GameEventPayload,
    type ProjectilePath,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { ArrowAttack, PendingAttackHit } from './characterState'
import type { AttackContext } from './combat'
import {
    arrowPhaseEvent,
    arrowReleaseOrigin,
    canAimProjectileAt,
} from './combatArchery'
import { sparkPhaseEvent } from './combatInterruption'
import { distance, facingDirection, moveToward } from './math'
import { revealOnNoise } from './stealth'
import { firstSolidImpact } from './tileRay'
import { withWorldSound } from './worldSound'

export function attackContactOrigin(
    actor: GameCharacter,
    { arrow, sparkPath }: PendingAttackHit
): Vector2 {
    return arrow === undefined
        ? (sparkPath?.origin ?? actor.position)
        : arrowReleaseOrigin(actor, arrow)
}

/** A selected shot follows the visible target at release. The facing strip
 * still controls approach and untargeted shots. */
export function selectedProjectileReaches(
    { maxRange, arrow, closeContactRadius }: PendingAttackHit,
    origin: Vector2,
    point: Vector2
): boolean {
    const length = distance(origin, point)
    if (maxRange === undefined || length > maxRange + 1e-8) {
        return false
    }
    return (
        arrow === undefined ||
        !crossedQuickShot(arrow, origin, point) ||
        (closeContactRadius !== undefined && length <= closeContactRadius)
    )
}

function crossedQuickShot(
    arrow: ArrowAttack,
    origin: Vector2,
    point: Vector2
): boolean {
    const facing = facingDirection(arrow.facing)
    return (
        arrow.abilityId === 'shot' &&
        (point.x - origin.x) * facing.x + (point.y - origin.y) * facing.y < 0
    )
}

export function compareAttackContacts(
    { arrow, targetId }: PendingAttackHit,
    origin: Vector2,
    first: { id: string; position: Vector2 },
    second: { id: string; position: Vector2 }
): number {
    if (arrow?.abilityId !== 'sniper_shot' || targetId !== undefined) {
        return (
            distance(origin, first.position) - distance(origin, second.position)
        )
    }
    const facing = facingDirection(arrow.facing)
    const alongAxis =
        (first.position.x - second.position.x) * facing.x +
        (first.position.y - second.position.y) * facing.y
    return alongAxis === 0 ? first.id.localeCompare(second.id) : alongAxis
}

export function directionalProjectileReaches(
    context: AttackContext,
    attack: PendingAttackHit,
    target: { position: Vector2 }
): boolean {
    const { navigation } = context
    if (
        navigation === undefined ||
        attack.targetId !== undefined ||
        attack.target !== undefined
    ) {
        return true
    }
    // The target may be visible at the edge of a strip cut short by a wall.
    const path = projectileReleasePath(context, attack, target)
    return (
        path === undefined ||
        firstSolidImpact(navigation.grid, path.origin, path.endpoint) ===
            undefined
    )
}

export function releaseAttackProjectiles(
    { actor, navigation }: AttackContext,
    attack: PendingAttackHit,
    path: ProjectilePath | undefined
): GameEventPayload[] {
    if (path === undefined) {
        return []
    }
    const { origin, endpoint } = path
    const projectile = {
        ...path,
        ...(attack.arrow !== undefined && {
            ammunition: attack.arrow.ammunition,
        }),
        endpoint: {
            ...(navigation?.visibleLineEndpoint(origin, endpoint) ?? endpoint),
        },
    }
    if (attack.sparkPath !== undefined) {
        return [{ ...sparkPhaseEvent(actor, attack, 'completed'), projectile }]
    }
    revealOnNoise(actor, 'weapon')
    return [
        withWorldSound(
            { ...arrowPhaseEvent(actor, attack, 'completed'), projectile },
            'attack',
            actor.locationId,
            origin,
            { sourceActorId: actor.id }
        ),
    ]
}

/** The same unoccluded segment feeds both wall collision and the visible release. */
export function projectileReleasePath(
    context: AttackContext,
    attack: PendingAttackHit,
    contact: { position: Vector2 } | undefined
): ProjectilePath | undefined {
    const { arrow, sparkPath, targetId, target } = attack
    if (arrow === undefined && sparkPath === undefined) {
        return undefined
    }
    const origin = { ...attackContactOrigin(context.actor, attack) }
    const selected = targetId !== undefined || target !== undefined
    const point = contact?.position ?? visibleMissAim(context, attack, origin)
    if (arrow !== undefined) {
        if (!selected) {
            return {
                origin,
                endpoint: directionalArrowAim(arrow, origin, point),
            }
        }
        return {
            origin,
            endpoint: selectedArrowAim(
                arrow,
                origin,
                point,
                contact !== undefined
            ),
        }
    }
    if (sparkPath === undefined || point === undefined) {
        return sparkPath
    }
    return {
        ...sparkPath,
        endpoint:
            selected && attack.maxRange !== undefined
                ? moveToward(origin, point, attack.maxRange)
                : alongFacing(sparkPath, point),
    }
}

/** Pending hits are resolved with a fresh context, which may have no target ID. */
function visibleMissAim(
    context: AttackContext,
    { targetId }: PendingAttackHit,
    origin: Vector2
): Vector2 | undefined {
    if (targetId === undefined) {
        return undefined
    }
    const target = context.targets.find(({ id }) => id === targetId)
    return target !== undefined &&
        canAimProjectileAt({ ...context, targetId }, target, origin)
        ? target.position
        : undefined
}

function selectedArrowAim(
    arrow: ArrowAttack,
    origin: Vector2,
    point: Vector2 = arrow.aim,
    hit: boolean
): Vector2 {
    // At point-blank range a target may step across the shooter during the draw.
    if (hit && crossedQuickShot(arrow, origin, point)) {
        return { ...origin }
    }
    return moveToward(origin, point, arrow.range)
}

function directionalArrowAim(
    arrow: ArrowAttack,
    origin: Vector2,
    target: Vector2 | undefined
): Vector2 {
    const path = forwardShot(origin, arrow.facing, arrow.range)
    return target === undefined ? path.endpoint : alongFacing(path, target)
}

function alongFacing(
    { origin, endpoint }: ProjectilePath,
    target: Vector2
): Vector2 {
    return {
        x: endpoint.x === origin.x ? origin.x : target.x,
        y: endpoint.y === origin.y ? origin.y : target.y,
    }
}
