import type {
    CartographyPath,
    CartographyStair,
    Vector2,
} from '@my-game-ratata/contracts'

import type { MapDocument } from './cartographyDocument'
import { cartographyCell, cartographyRoomAt } from './cartographyWorld'
import type { GameCharacter } from './character'
import type { DungeonPassage } from './dungeonMapData'
import type { MovementLeg } from './movement'
import type { LocationState } from './worldLocationState'
import { dungeonPassageDestination } from './worldPassages'

interface FloorTrail {
    from?: string
    cells: Set<number>
    paths: Map<string, CartographyPath>
}

export class CartographyTrail {
    private readonly floors = new Map<string, FloorTrail>()
    private readonly stairs = new Map<string, CartographyStair>()
    private lastFloor: string | undefined
    private death: number | undefined
    private lastPosition: Vector2 | undefined

    public reset(): void {
        const previous =
            this.lastFloor === undefined
                ? undefined
                : this.floors.get(this.lastFloor)
        if (previous !== undefined) {
            delete previous.from
            previous.cells.clear()
        }
        this.lastFloor = undefined
        this.lastPosition = undefined
    }

    public observe(
        actor: GameCharacter,
        floor: LocationState,
        leg?: MovementLeg
    ): void {
        const id = floor.description.id
        const from = leg?.from ?? actor.position
        if (
            this.lastFloor !== id ||
            this.death !== actor.deathSequence ||
            !samePosition(this.lastPosition, from)
        ) {
            this.reset()
        }
        this.death = actor.deathSequence
        this.lastFloor = id
        const trail = this.floors.get(id) ?? {
            cells: new Set(),
            paths: new Map(),
        }
        this.floors.set(id, trail)
        const to = leg?.to ?? actor.position
        this.observePosition(floor, from, trail)
        this.observePosition(floor, to, trail)
        this.lastPosition = to
    }

    private observePosition(
        floor: LocationState,
        point: Vector2,
        trail: FloorTrail
    ): void {
        const room = cartographyRoomAt(floor, point)
        if (room === undefined) {
            if (trail.from !== undefined) {
                trail.cells.add(cartographyCell(floor.navigation, point))
            }
            return
        }
        if (
            trail.from !== undefined &&
            trail.from !== room.id &&
            trail.cells.size > 0
        ) {
            const id = [trail.from, room.id].sort().join('>')
            const previous = trail.paths.get(id)
            const cells = [
                ...new Set([...(previous?.cells ?? []), ...trail.cells]),
            ]
            trail.paths.set(id, { from: trail.from, to: room.id, cells })
        }
        trail.from = room.id
        trail.cells.clear()
    }

    public cross(
        passage: DungeonPassage,
        source: LocationState,
        destination: LocationState
    ): void {
        if (
            source.description.dungeonId === undefined ||
            source.description.dungeonId !== destination.description.dungeonId
        ) {
            return
        }
        const counterpart = dungeonPassageDestination(
            passage,
            source.description.id,
            destination.navigation
        )
        if (counterpart === undefined) {
            return
        }
        const from = stairEndpoint(source, passage.arrival, passage.position)
        const to = stairEndpoint(
            destination,
            counterpart.arrival,
            counterpart.position
        )
        if (from === undefined || to === undefined) {
            return
        }
        const id = [passage.id, counterpart.id].sort().join('>')
        this.stairs.set(id, { id, from, to })
    }

    public apply(doc: MapDocument): boolean {
        let corridorsChanged = false
        for (const floor of doc.floors) {
            const paths = this.floors.get(floor.id)?.paths.values()
            corridorsChanged = applyCorridors(floor, paths) || corridorsChanged
        }
        const stairsChanged = this.applyStairs(doc)
        return corridorsChanged || stairsChanged
    }

    private applyStairs(doc: MapDocument): boolean {
        let changed = false
        const has = (end: CartographyStair['from']) =>
            doc.floors.some(
                ({ id, rooms }) =>
                    id === end.locationId &&
                    rooms.some(({ id }) => id === end.roomId)
            )
        for (const stair of this.stairs.values()) {
            if (
                has(stair.from) &&
                has(stair.to) &&
                !doc.stairs.some(({ id }) => id === stair.id)
            ) {
                doc.stairs.push(stair)
                changed = true
            }
        }
        return changed
    }
}

function applyCorridors(
    floor: MapDocument['floors'][number],
    paths: Iterable<CartographyPath> | undefined
): boolean {
    if (paths === undefined) {
        return false
    }
    const ids = new Set(floor.rooms.map(({ id }) => id))
    const cells = new Set(floor.corridors)
    for (const path of paths) {
        if (ids.has(path.from) && ids.has(path.to)) {
            for (const cell of path.cells) {
                cells.add(cell)
            }
        }
    }
    if (cells.size === floor.corridors.length) {
        return false
    }
    floor.corridors = [...cells].sort((a, b) => a - b)
    return true
}

function samePosition(a: Vector2 | undefined, b: Vector2): boolean {
    return a !== undefined && Math.hypot(a.x - b.x, a.y - b.y) <= 0.0001
}

function stairEndpoint(
    floor: LocationState,
    landing: Vector2,
    position: Vector2
) {
    const room =
        cartographyRoomAt(floor, landing) ?? cartographyRoomAt(floor, position)
    if (room === undefined) {
        return undefined
    }
    const { tileWidth, tileHeight } = floor.navigation.grid
    return {
        locationId: floor.description.id,
        roomId: room.id,
        position: { x: position.x / tileWidth, y: position.y / tileHeight },
    }
}
