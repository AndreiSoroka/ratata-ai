import {
    forwardShot,
    type GameEventPayload,
    SHOT_HALF_WIDTH,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { ArrowAttack, PendingAttackHit } from './characterState'
import type { AttackContext } from './combat'
import { arrowPhaseEvent, arrowReleaseOrigin } from './combatArchery'
import { sparkPhaseEvent } from './combatInterruption'
import { distance, facingDirection } from './math'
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

export function directionalSniperReaches(
    { navigation }: AttackContext,
    { arrow, targetId }: PendingAttackHit,
    target: Vector2
): boolean {
    if (
        navigation === undefined ||
        arrow?.abilityId !== 'sniper_shot' ||
        targetId !== undefined
    ) {
        return true
    }
    const aim = directionalArrowAim(arrow, arrow.origin, target, false)
    return firstSolidImpact(navigation.grid, arrow.origin, aim) === undefined
}

export function releaseAttackProjectiles(
    context: AttackContext,
    attack: PendingAttackHit,
    contact: { position: Vector2 } | undefined
): GameEventPayload[] {
    return attack.sparkPath === undefined
        ? arrowReleaseEvents(context, attack, contact)
        : [releaseSpark(context, attack, attack.sparkPath, contact?.position)]
}
function releaseSpark(
    { actor, navigation }: AttackContext,
    attack: PendingAttackHit,
    path: NonNullable<PendingAttackHit['sparkPath']>,
    contact: Vector2 | undefined
): GameEventPayload {
    const aim = contact ?? path.endpoint
    const endpoint = navigation?.visibleLineEndpoint(path.origin, aim) ?? aim
    return {
        ...sparkPhaseEvent(actor, attack, 'completed'),
        projectile: { ...path, endpoint: { ...endpoint } },
    }
}

function arrowReleaseEvents(
    context: AttackContext,
    attack: PendingAttackHit,
    target: { position: Vector2 } | undefined
): GameEventPayload[] {
    const { actor, navigation } = context
    const path = arrowReleasePath(actor, attack, target)
    if (path === undefined) {
        return []
    }
    revealOnNoise(actor, 'weapon')
    const { origin, aim } = path
    const endpoint = navigation?.visibleLineEndpoint(origin, aim) ?? aim
    return [
        withWorldSound(
            {
                ...arrowPhaseEvent(actor, attack, 'completed'),
                projectile: { origin, endpoint: { ...endpoint } },
            },
            'attack',
            actor.locationId,
            origin,
            { sourceActorId: actor.id }
        ),
    ]
}

export function arrowReleasePath(
    actor: GameCharacter,
    { arrow, targetId }: PendingAttackHit,
    target: { position: Vector2 } | undefined
): { origin: Vector2; aim: Vector2 } | undefined {
    if (arrow === undefined) {
        return undefined
    }
    const origin = { ...arrowReleaseOrigin(actor, arrow) }
    const aim =
        arrow.abilityId === 'shot' || targetId === undefined
            ? directionalArrowAim(
                  arrow,
                  origin,
                  target?.position,
                  targetId !== undefined
              )
            : (target?.position ?? arrow.aim)
    return { origin, aim }
}

function directionalArrowAim(
    arrow: ArrowAttack,
    origin: Vector2,
    target: Vector2 | undefined,
    hasCharacterTarget: boolean
): Vector2 {
    const { endpoint } = forwardShot(origin, arrow.facing, arrow.range)
    if (target === undefined) {
        return endpoint
    }
    if (hasCharacterTarget) {
        const facing = facingDirection(arrow.facing)
        const dx = target.x - origin.x
        const dy = target.y - origin.y
        // A close contact can cross the shooter without redirecting the shot behind them.
        if (dx * facing.x + dy * facing.y < 0) {
            return origin
        }
        if (Math.abs(dx * facing.y - dy * facing.x) > SHOT_HALF_WIDTH) {
            return target
        }
    }
    return {
        x: endpoint.x === origin.x ? origin.x : target.x,
        y: endpoint.y === origin.y ? origin.y : target.y,
    }
}
