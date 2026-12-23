import {
    getWorldLocationDefinition,
    type Vector2,
    WORLD_DIRECTIONS,
    type WorldDirection,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'

import { cartRoadArrival } from './cartMovement'
import type { GameCharacter } from './character'
import { findActorPath } from './doorNavigation'
import type { NavigationService } from './navigation'
import { isRoad } from './navigationRoads'
import type { GameRoom } from './room'

export function edgeExitDirection(
    position: Vector2,
    intent: Vector2,
    navigation: NavigationService
): Vector2 | undefined {
    const { tileWidth, tileHeight, worldWidth, worldHeight } =
        navigation.summary
    const epsilon = 0.01
    if (intent.x < 0 && position.x <= tileWidth / 2 + epsilon) {
        return { x: -1, y: 0 }
    }
    if (intent.x > 0 && position.x >= worldWidth - tileWidth / 2 - epsilon) {
        return { x: 1, y: 0 }
    }
    if (intent.y < 0 && position.y <= tileHeight / 2 + epsilon) {
        return { x: 0, y: -1 }
    }
    if (intent.y > 0 && position.y >= worldHeight - tileHeight / 2 - epsilon) {
        return { x: 0, y: 1 }
    }
    return undefined
}

export function surfaceArrival(
    position: Vector2,
    direction: Vector2,
    origin: NavigationService,
    destination: NavigationService
): Vector2 | undefined {
    if (origin.isSolidTile(origin.worldToTile(position))) {
        return undefined
    }
    const { tileWidth, tileHeight, worldWidth, worldHeight } =
        destination.summary
    const marginX = tileWidth * 2.5
    const marginY = tileHeight * 2.5
    const arrival = {
        x:
            direction.x > 0
                ? marginX
                : direction.x < 0
                  ? worldWidth - marginX
                  : position.x,
        y:
            direction.y > 0
                ? marginY
                : direction.y < 0
                  ? worldHeight - marginY
                  : position.y,
    }
    // The automatic inset must not skip water between the seam and the landing.
    const tile = destination.worldToTile(arrival)
    for (let inset = 0; inset <= 2; inset++) {
        if (
            destination.isSolidTile({
                x: tile.x - inset * direction.x,
                y: tile.y - inset * direction.y,
            })
        ) {
            return undefined
        }
    }
    return arrival
}

export function regionalRoute(
    fromId: string,
    targetId: string,
    connected: (
        from: string,
        to: string,
        direction: WorldDirection
    ) => boolean = () => true
): string[] | undefined {
    if (
        getWorldLocationDefinition(fromId) === undefined ||
        getWorldLocationDefinition(targetId) === undefined
    ) {
        return undefined
    }
    const pending = [[fromId]]
    const seen = new Set([fromId])
    for (const route of pending) {
        const last = route.at(-1)
        if (last === targetId) {
            return route
        }
        if (last === undefined) {
            continue
        }
        for (const direction of Object.keys(
            WORLD_DIRECTIONS
        ) as WorldDirection[]) {
            const neighbor = worldLocationNeighbor(last, direction)
            if (
                neighbor !== undefined &&
                !seen.has(neighbor.id) &&
                connected(last, neighbor.id, direction)
            ) {
                seen.add(neighbor.id)
                pending.push([...route, neighbor.id])
            }
        }
    }
    return undefined
}

export function regionalDirection(
    fromId: string,
    toId: string
): WorldDirection | undefined {
    return (Object.keys(WORLD_DIRECTIONS) as WorldDirection[]).find(
        (direction) => worldLocationNeighbor(fromId, direction)?.id === toId
    )
}

export interface RegionalExit {
    point: Vector2
    direction: WorldDirection
    nextLocationId: string
}

export function regionalCartExit(
    actor: GameCharacter,
    targetId: string,
    room: Pick<GameRoom, 'navigationFor' | 'profile'>
): RegionalExit | undefined {
    if (room.profile === 'debug') {
        return undefined
    }
    const roads = (from: string, to: string, direction: WorldDirection) => {
        const source = room.navigationFor({ locationId: from })
        const destination = room.navigationFor({ locationId: to })
        const axis = WORLD_DIRECTIONS[direction]
        return edgePoints(source, direction).filter((point) => {
            if (!isRoad(source, point)) {
                return false
            }
            const arrival = surfaceArrival(point, axis, source, destination)
            return (
                arrival !== undefined &&
                cartRoadArrival(destination, arrival, axis) !== undefined
            )
        })
    }
    const route = regionalRoute(
        actor.locationId,
        targetId,
        (from, to, direction) => roads(from, to, direction).length > 0
    )
    const next = route?.[1]
    if (next === undefined) {
        return undefined
    }
    const direction = regionalDirection(actor.locationId, next)
    if (direction === undefined) {
        return undefined
    }
    const navigation = room.navigationFor(actor)
    const candidates = roads(actor.locationId, next, direction)
    // Aim for the middle so a cart trailing a sideways approach stays on the road.
    const center = candidates[Math.floor(candidates.length / 2)]
    return center === undefined
        ? undefined
        : chooseExit(candidates, center, direction, next, navigation, (point) =>
              findActorPath(navigation, actor, point)
          )
}

function edgePoints(
    navigation: NavigationService,
    direction: WorldDirection
): Vector2[] {
    const { width, height } = navigation.grid
    const axis = WORLD_DIRECTIONS[direction]
    const length = axis.x === 0 ? width : height
    return Array.from({ length: Math.max(0, length - 2) }, (_, offset) =>
        navigation.tileToWorld({
            x: axis.x === 0 ? offset + 1 : axis.x < 0 ? 0 : width - 1,
            y: axis.y === 0 ? offset + 1 : axis.y < 0 ? 0 : height - 1,
        })
    )
}

/** Resolve a real reachable edge on one authored side, excluding accidental corner/other-side hops. */
export function regionalExit(
    from: Vector2,
    locationId: string,
    nextLocationId: string,
    navigation: NavigationService,
    preferredPoint?: Vector2,
    pathTo: (target: Vector2) => readonly Vector2[] = (target) =>
        navigation.findPathWorld(from, target)
): RegionalExit | undefined {
    const direction = regionalDirection(locationId, nextLocationId)
    if (direction === undefined) {
        return undefined
    }
    const { worldWidth, worldHeight } = navigation.summary
    const gate = navigation.grid.landmarks?.find(
        (landmark) => landmark.direction === direction
    )
    const preferred = preferredPoint ??
        gate?.position ?? {
            x: worldWidth / 2,
            y: worldHeight / 2,
        }
    return chooseExit(
        edgePoints(navigation, direction),
        preferred,
        direction,
        nextLocationId,
        navigation,
        pathTo
    )
}

function chooseExit(
    candidates: Vector2[],
    preferred: Vector2,
    direction: WorldDirection,
    nextLocationId: string,
    navigation: NavigationService,
    pathTo: (target: Vector2) => readonly Vector2[]
): RegionalExit | undefined {
    candidates.sort(
        (a, b) =>
            Math.hypot(a.x - preferred.x, a.y - preferred.y) -
            Math.hypot(b.x - preferred.x, b.y - preferred.y)
    )
    for (const point of candidates) {
        const path = pathTo(point)
        if (
            path.length > 0 &&
            path.every((waypoint) =>
                permittedExitPoint(waypoint, direction, navigation)
            )
        ) {
            return { point, direction, nextLocationId }
        }
    }
    return undefined
}

function permittedExitPoint(
    point: Vector2,
    direction: WorldDirection,
    navigation: NavigationService
): boolean {
    const { tileWidth, tileHeight, worldWidth, worldHeight } =
        navigation.summary
    return (
        (direction === 'west' || point.x > tileWidth / 2) &&
        (direction === 'east' || point.x < worldWidth - tileWidth / 2) &&
        (direction === 'north' || point.y > tileHeight / 2) &&
        (direction === 'south' || point.y < worldHeight - tileHeight / 2)
    )
}
