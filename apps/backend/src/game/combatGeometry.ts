import {
    type AttackAbilityId,
    type AttackZone,
    SHOT_HALF_WIDTH,
    SPARK_HALF_WIDTH,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { effectiveAbility } from './effectiveParameters'
import { effectiveOrdinaryAttackZones } from './fatZombieModifiers'
import { distance, resolveFacing } from './math'
import type { NavigationService } from './navigation'

/** Project an ordinary attack facing the target without turning the actor. */
export function inAttackReach(
    actor: GameCharacter,
    origin: Vector2,
    target: Vector2,
    navigation: NavigationService
): boolean {
    const facing = resolveFacing(
        { x: target.x - origin.x, y: target.y - origin.y },
        actor.facing
    )
    const tileWidth = navigation.grid.tileWidth
    const kind = actor.config.basicAttackKind
    return isInZones(
        { position: target },
        kind === 'melee'
            ? buildAttackZones(actor, tileWidth, origin, facing)
            : forwardAttackZones(
                  { id: actor.id, position: origin, facing },
                  effectiveAbility(
                      actor,
                      kind === 'arrow' ? 'shot' : 'spark',
                      tileWidth
                  ).range,
                  kind === 'arrow' ? SHOT_HALF_WIDTH : SPARK_HALF_WIDTH
              )
    )
}

export function buildAttackZones(
    actor: Pick<
        GameCharacter,
        | 'archetype'
        | 'config'
        | 'position'
        | 'facing'
        | 'id'
        | 'progression'
        | 'equipment'
    >,
    tileSize: number,
    position = actor.position,
    facing = actor.facing
): AttackZone[] {
    return effectiveOrdinaryAttackZones(actor).map((zone) => {
        const rotated = rotateZone(zone, facing)
        const minX = position.x + rotated.minX * tileSize
        const minY = position.y + rotated.minY * tileSize
        const maxX = position.x + rotated.maxX * tileSize
        const maxY = position.y + rotated.maxY * tileSize

        return {
            maxX: Math.max(minX, maxX),
            maxY: Math.max(minY, maxY),
            minX: Math.min(minX, maxX),
            minY: Math.min(minY, maxY),
            ownerId: actor.id,
        }
    })
}

function rotateZone(
    zone: Omit<AttackZone, 'ownerId'>,
    facing: GameCharacter['facing']
): Omit<AttackZone, 'ownerId'> {
    const points = [
        rotatePoint(zone.minX, zone.minY, facing),
        rotatePoint(zone.minX, zone.maxY, facing),
        rotatePoint(zone.maxX, zone.minY, facing),
        rotatePoint(zone.maxX, zone.maxY, facing),
    ]

    return {
        maxX: Math.max(...points.map((point) => point.x)),
        maxY: Math.max(...points.map((point) => point.y)),
        minX: Math.min(...points.map((point) => point.x)),
        minY: Math.min(...points.map((point) => point.y)),
    }
}

function rotatePoint(
    x: number,
    y: number,
    facing: GameCharacter['facing']
): { x: number; y: number } {
    switch (facing) {
        case 'up':
            return { x, y: -y }
        case 'left':
            return { x: -y, y: x }
        case 'right':
            return { x: y, y: -x }
        case 'down':
            return { x, y }
    }
}

export function isInZones(
    target: { position: Vector2 },
    zones: AttackZone[]
): boolean {
    return zones.some(
        (zone) =>
            target.position.x >= zone.minX &&
            target.position.x <= zone.maxX &&
            target.position.y >= zone.minY &&
            target.position.y <= zone.maxY
    )
}

export function buildAbilityAttackZones(
    actor: GameCharacter,
    id: AttackAbilityId,
    tileWidth = 0,
    hasCharacterTarget = false,
    range = effectiveAbility(actor, id, tileWidth).range
): AttackZone[] {
    return id === 'shot'
        ? quickShotZones(actor, range, hasCharacterTarget ? tileWidth : 0)
        : forwardAttackZones(
              actor,
              range,
              id === 'sniper_shot' ? SHOT_HALF_WIDTH : SPARK_HALF_WIDTH
          )
}

/** Approaching must clear both the existing facing corridor and the flight limit. */
export function reachedAbilityLane(
    actor: GameCharacter,
    target: { position: Vector2 },
    id: 'shot' | 'spark' | 'skeleton_strike',
    tileWidth: number,
    characterTarget: boolean
): boolean {
    const range = effectiveAbility(actor, id, tileWidth).range
    return (
        (id === 'skeleton_strike' ||
            distance(actor.position, target.position) <= range + 1e-8) &&
        isInZones(
            target,
            buildAbilityAttackZones(
                actor,
                id,
                tileWidth,
                characterTarget,
                range
            )
        )
    )
}

export function quickShotZones(
    actor: Pick<GameCharacter, 'id' | 'position' | 'facing'>,
    range: number,
    closeRange: number
): AttackZone[] {
    const zones = forwardAttackZones(actor, range, SHOT_HALF_WIDTH)
    if (closeRange > SHOT_HALF_WIDTH) {
        zones.push(
            ...forwardAttackZones(
                actor,
                Math.min(range, closeRange),
                closeRange
            )
        )
    }
    return zones
}

export function forwardAttackZones(
    actor: Pick<GameCharacter, 'id' | 'position' | 'facing'>,
    range: number,
    width: number
): AttackZone[] {
    const rotated = rotateZone(
        { minX: -width, maxX: width, minY: 0, maxY: range },
        actor.facing
    )
    return [
        {
            ownerId: actor.id,
            minX: actor.position.x + rotated.minX,
            maxX: actor.position.x + rotated.maxX,
            minY: actor.position.y + rotated.minY,
            maxY: actor.position.y + rotated.maxY,
        },
    ]
}

/** Inclusive exact contact geometry. A square proxy is never used for a sector or circle. */
export function isInAttackGeometry(
    point: Vector2,
    geometry: import('@my-game-ratata/contracts').AttackGeometry
): boolean {
    if (geometry.kind === 'rectangles') {
        return isInZones({ position: point }, geometry.zones)
    }
    const dx = point.x - geometry.center.x,
        dy = point.y - geometry.center.y
    const length = Math.hypot(dx, dy)
    if (length > geometry.radius + 1e-8) {
        return false
    }
    if (geometry.kind === 'circle' || length < 1e-8) {
        return true
    }
    const dot = (dx * geometry.direction.x + dy * geometry.direction.y) / length
    return dot + 1e-8 >= Math.cos((geometry.angleDegrees * Math.PI) / 360)
}
