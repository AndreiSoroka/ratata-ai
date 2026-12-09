import {
    GRAVE_FOOTPRINT_SIZE,
    graveBounds,
    type GraveSourceDefinition,
    overlaps,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { clamp, distance } from './math'
import type { NavigationService } from './navigation'

const edgeMarginTiles = 2

/** Keep two full terrain tiles between a final grave's footprint and the map edge. */
export function finalGravePosition(
    death: Vector2,
    navigation: NavigationService,
    occupied: readonly WorldObjectBounds[] = []
): Vector2 | undefined {
    const { tileWidth, tileHeight, worldWidth, worldHeight } =
        navigation.summary
    const half = GRAVE_FOOTPRINT_SIZE / 2
    const left = edgeMarginTiles * tileWidth + half
    const top = edgeMarginTiles * tileHeight + half
    const right = worldWidth - left
    const bottom = worldHeight - top
    const origin = navigation.worldToTile(death)
    if (left > right || top > bottom || navigation.isSolidTile(origin)) {
        return undefined
    }
    const fits = (point: Vector2) =>
        point.x >= left &&
        point.x <= right &&
        point.y >= top &&
        point.y <= bottom &&
        !occupied.some((bounds) => overlaps(graveBounds(point), bounds)) &&
        navigation
            .cellsInBounds(graveBounds(point))
            .every((index) => navigation.grid.solid[index] !== true)
    const clamped = {
        x: clamp(death.x, left, right),
        y: clamp(death.y, top, bottom),
    }
    if (fits(clamped) && navigation.findPathWorld(death, clamped).length > 0) {
        return clamped
    }

    // Search only connected ground, so an inward shift cannot jump a wall or river.
    const queue = [origin]
    const visited = new Set([origin.y * navigation.grid.width + origin.x])
    let nearest: Vector2 | undefined
    for (const tile of queue) {
        const point = navigation.tileToWorld(tile)
        if (fits(point) && closerToDeath(point, nearest, death)) {
            nearest = point
        }
        for (const neighbor of navigation.walkableNeighbors(tile)) {
            const index = neighbor.y * navigation.grid.width + neighbor.x
            if (!visited.has(index)) {
                visited.add(index)
                queue.push(neighbor)
            }
        }
    }
    return nearest
}

function closerToDeath(
    point: Vector2,
    current: Vector2 | undefined,
    death: Vector2
): boolean {
    if (current === undefined) {
        return true
    }
    const distance = (point.x - death.x) ** 2 + (point.y - death.y) ** 2
    const previous = (current.x - death.x) ** 2 + (current.y - death.y) ** 2
    if (distance !== previous) {
        return distance < previous
    }
    return point.y < current.y || (point.y === current.y && point.x < current.x)
}

export interface GraveGround {
    characters: ReadonlyMap<string, GameCharacter>
    navigation: (locationId: string) => NavigationService
    occupants: (locationId: string) => readonly WorldObjectBounds[]
}
export function safeSkeletonSpawn(
    entry: GraveSourceDefinition,
    navigation: NavigationService,
    context: GraveGround,
    connected = false
): Vector2 | undefined {
    const occupied = occupiedGround(entry.locationId, context)
    const origin = navigation.worldToTile(entry.position)
    const candidates: Vector2[] = []
    for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
            const tile = { x: origin.x + dx, y: origin.y + dy }
            if (!navigation.isSolidTile(tile)) {
                candidates.push(navigation.tileToWorld(tile))
            }
        }
    }
    candidates.sort(
        (a, b) => distance(a, entry.position) - distance(b, entry.position)
    )
    return candidates.find(
        (point) =>
            occupied.every((bounds) => !overlaps(bodyBounds(point), bounds)) &&
            (!connected ||
                navigation.findPathWorld(entry.position, point).length > 0)
    )
}

export function occupiedGround(
    locationId: string,
    context: GraveGround
): WorldObjectBounds[] {
    return [
        ...context.occupants(locationId),
        ...[...context.characters.values()]
            .filter((actor) => actor.locationId === locationId)
            .map((actor) => bodyBounds(actor.position)),
    ]
}

function bodyBounds(point: Vector2): WorldObjectBounds {
    return { x: point.x - 8, y: point.y - 8, width: 16, height: 16 }
}
