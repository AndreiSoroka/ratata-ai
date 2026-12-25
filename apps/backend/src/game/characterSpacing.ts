import type { Vector2 } from '@my-game-ratata/contracts'

import type { CompanionWorld } from './agentDecisions'
import type { GameCharacter } from './character'
import { buildAttackZones, isInZones } from './combatGeometry'
import { available } from './crimeRules'
import { findActorPath } from './doorNavigation'
import { distance, normalize, resolveFacing } from './math'
import type { NavigationService } from './navigation'

export const characterClearance = 16
export const stepAsideDistance = 24
export const spacingEpsilon = 1e-8
const standingDirections = [
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: 0 },
    { x: -1, y: -1 },
    { x: 0, y: -1 },
    { x: 1, y: -1 },
].map(normalize)

export function liveSpacingPeer(actor: GameCharacter, other: GameCharacter) {
    return (
        other.id !== actor.id &&
        other.locationId === actor.locationId &&
        available(other)
    )
}

export function standingOccupancy(
    actor: GameCharacter,
    characters: readonly GameCharacter[]
): Vector2[] {
    return characters
        .filter((other) => liveSpacingPeer(actor, other))
        .flatMap((other) => {
            const destination = other.path.at(-1)
            return destination === undefined
                ? [other.position]
                : [other.position, destination]
        })
}

type StandingApproach =
    | { kind: 'arrived' }
    | { kind: 'followingPath' }
    | { kind: 'approaching'; path: Vector2[] }
    | { kind: 'unavailable' }

/** A soft preference for a reachable place near another character or an anchor. */
export function findStandingApproach(
    actor: GameCharacter,
    target: GameCharacter | Vector2,
    world: Pick<CompanionWorld, 'charactersFor' | 'navigationFor'>,
    range: number,
    retainPath = false
): StandingApproach {
    const navigation = world.navigationFor(actor)
    const fixedAnchor = 'x' in target
    const center = fixedAnchor ? target : target.position
    const occupied = standingOccupancy(
        actor,
        world.charactersFor?.(actor) ?? (fixedAnchor ? [] : [target])
    )
    const canStand = (point: Vector2) =>
        distance(point, center) <= range + spacingEpsilon &&
        clearOfPeers(point, occupied) &&
        navigation.hasLineOfSight(point, center)
    if (canStand(actor.position)) {
        return { kind: 'arrived' }
    }
    if (retainPath && canKeepStandingPath(actor, navigation, canStand)) {
        return { kind: 'followingPath' }
    }
    const path = pathToStandingPlace(
        actor,
        center,
        fixedAnchor
            ? [0, range, range / 2]
            : [characterClearance + 1, stepAsideDistance, range - 1],
        navigation,
        canStand,
        fixedAnchor ? occupied : []
    )
    return path === undefined
        ? { kind: 'unavailable' }
        : { kind: 'approaching', path }
}

function canKeepStandingPath(
    actor: GameCharacter,
    navigation: NavigationService,
    canStand: (point: Vector2) => boolean
): boolean {
    const destination = actor.path.at(-1)
    return (
        destination !== undefined &&
        insideTravelEdges(destination, navigation) &&
        canStand(destination)
    )
}

/** A nearby attack position uses the same reach and sight as a real swing. */
export function findAttackApproachPath(
    actor: GameCharacter,
    target: Pick<GameCharacter, 'position'>,
    navigation: NavigationService
): Vector2[] {
    if (actor.config.basicAttackKind !== 'melee') {
        return findActorPath(navigation, actor, target.position)
    }
    return (
        pathNearAttack(actor, target, navigation, []) ??
        findActorPath(navigation, actor, target.position)
    )
}

export function findSpacedAttackApproachPath(
    actor: GameCharacter,
    target: GameCharacter,
    navigation: NavigationService,
    characters: readonly GameCharacter[]
): Vector2[] | undefined {
    if (actor.archetype !== 'skeleton' && actor.archetype !== 'wolf') {
        return undefined
    }
    const radius = characterClearance + navigation.grid.tileWidth * 2
    const occupied = standingOccupancy(
        actor,
        characters.filter(
            (other) => other.archetype === actor.archetype && other !== target
        )
    ).filter((point) => distance(point, target.position) < radius)
    if (target.archetype === actor.archetype) {
        occupied.push(target.position)
    }
    // Undefined delegates to normal pursuit. An empty path waits for a vacant spot.
    return occupied.length === 0
        ? undefined
        : (pathNearAttack(actor, target, navigation, occupied) ?? [])
}

function pathNearAttack(
    actor: GameCharacter,
    target: Pick<GameCharacter, 'position'>,
    navigation: NavigationService,
    occupied: readonly Vector2[]
): Vector2[] | undefined {
    const tileSize = navigation.grid.tileWidth
    const radii = [tileSize * 0.75, tileSize * 0.5]
    if (occupied.length > 0) {
        radii.unshift(characterClearance + 1, characterClearance)
    }
    const canAttackFrom = (point: Vector2) =>
        distance(point, target.position) > tileSize / 4 &&
        clearOfPeers(point, occupied) &&
        !navigation.isSolidTile(navigation.worldToTile(point)) &&
        navigation.hasLineOfSight(point, target.position) &&
        isInZones(
            target,
            buildAttackZones(
                actor,
                tileSize,
                point,
                resolveFacing(
                    {
                        x: target.position.x - point.x,
                        y: target.position.y - point.y,
                    },
                    actor.facing
                )
            )
        )
    return pathToStandingPlace(
        actor,
        target.position,
        radii,
        navigation,
        canAttackFrom,
        occupied
    )
}

function pathToStandingPlace(
    actor: GameCharacter,
    center: Vector2,
    radii: readonly number[],
    navigation: NavigationService,
    canStand: (point: Vector2) => boolean,
    occupied: readonly Vector2[] = []
): Vector2[] | undefined {
    const candidates = radii.flatMap((radius) =>
        radius === 0
            ? [center]
            : standingDirections.map((direction) =>
                  offset(center, direction, radius)
              )
    )
    candidates.sort(
        (a, b) => distance(actor.position, a) - distance(actor.position, b)
    )
    const destination = actor.path.at(-1)
    if (destination !== undefined) {
        candidates.unshift(destination)
    }
    const tryCandidates = (occupied: readonly Vector2[]) =>
        firstStandingPath(actor, candidates, navigation, occupied, canStand)
    return (
        tryCandidates(occupied) ??
        (occupied.length > 0 ? tryCandidates([]) : undefined)
    )
}

function firstStandingPath(
    actor: GameCharacter,
    candidates: readonly Vector2[],
    navigation: NavigationService,
    occupied: readonly Vector2[],
    canStand: (point: Vector2) => boolean
): Vector2[] | undefined {
    for (const point of candidates) {
        if (!insideTravelEdges(point, navigation) || !canStand(point)) {
            continue
        }
        const end = navigation.worldToTile(point)
        const path = findActorPath(
            navigation,
            actor,
            point,
            actor.position,
            occupied.length === 0
                ? undefined
                : (tile) =>
                      (tile.x === end.x && tile.y === end.y) ||
                      clearOfPeers(navigation.tileToWorld(tile), occupied)
        )
        if (path.length > 0) {
            return path
        }
    }
    return undefined
}

function clearOfPeers(point: Vector2, occupied: readonly Vector2[]): boolean {
    return occupied.every(
        (other) => distance(point, other) + spacingEpsilon >= characterClearance
    )
}

/** A short direct step through ordinary terrain collision. */
export function sideStepDestination(
    actor: GameCharacter,
    occupied: readonly Vector2[],
    navigation: NavigationService,
    accepts: (point: Vector2) => boolean = () => true,
    stride = stepAsideDistance
): Vector2 | undefined {
    let rotation = 0
    for (const char of actor.id) {
        rotation = (rotation + char.charCodeAt(0)) % standingDirections.length
    }
    let best: { position: Vector2; score: number } | undefined
    for (const direction of [
        ...standingDirections.slice(rotation),
        ...standingDirections.slice(0, rotation),
    ]) {
        const position = offset(actor.position, direction, stride)
        if (!accepts(position)) {
            continue
        }
        const delta = {
            x: position.x - actor.position.x,
            y: position.y - actor.position.y,
        }
        if (
            distance(
                navigation.moveWithCollision(actor.position, delta),
                position
            ) > 0.01
        ) {
            continue
        }
        const score = Math.min(
            ...occupied.map((point) => distance(point, position))
        )
        if (
            score >= characterClearance &&
            (best === undefined || score > best.score)
        ) {
            best = { position, score }
        }
    }
    return best?.position
}

export function insideTravelEdges(
    point: Vector2,
    navigation: NavigationService
) {
    const { tileWidth, tileHeight, worldWidth, worldHeight } =
        navigation.summary
    return (
        point.x > tileWidth / 2 &&
        point.x < worldWidth - tileWidth / 2 &&
        point.y > tileHeight / 2 &&
        point.y < worldHeight - tileHeight / 2
    )
}

function offset(center: Vector2, direction: Vector2, radius: number): Vector2 {
    return {
        x: center.x + direction.x * radius,
        y: center.y + direction.y * radius,
    }
}
