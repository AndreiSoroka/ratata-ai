import type {
    AdventureResourceNode,
    CartographyRoom,
    Vector2,
    WorldLocationDefinition,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'

import {
    type CartographySurface,
    createCartographySurface,
} from './cartographySurface'
import {
    type CartographySurveyPoint,
    CartographyViewpoints,
    type SurfaceViewpoint,
} from './cartographyViewpoints'
export { cartographyCell } from './cartographySurface'
export type { CartographySurveyPoint } from './cartographyViewpoints'
import type { DungeonSecretDefinition } from './dungeonSecretData'
import { containsBuildingPoint } from './mapBuildings'
import type { NavigationService } from './navigation'
import type { TiledMap } from './navigationGrid'
import type { LocationState } from './worldLocationState'

export interface CartographyRoomDefinition extends CartographyRoom {
    secretId?: string
}

export function createCartographyWorld(
    source: (id: string) => TiledMap | undefined,
    navigation: (id: string) => NavigationService,
    definition: (id: string) => WorldLocationDefinition | undefined,
    secretDefinitions: (id: string) => readonly DungeonSecretDefinition[],
    seed: () => string,
    plants: () => readonly AdventureResourceNode[]
) {
    const surfaces = new Map<string, CartographySurface>()
    const fields = new WeakMap<NavigationService, CartographyViewpoints>()
    const rooms = new Map<string, CartographyRoomDefinition[]>()
    function surface(id: string): CartographySurface | undefined {
        const cached = surfaces.get(id)
        if (cached !== undefined) {
            return cached
        }
        const map = source(id)
        const surfaceDefinition = definition(id)
        if (map === undefined || surfaceDefinition === undefined) {
            return undefined
        }
        const result = createCartographySurface(
            surfaceDefinition,
            map,
            navigation(id)
        )
        surfaces.set(id, result)
        return result
    }
    return {
        surface,
        viewpoints: (
            id: string,
            actor: { readonly id: string },
            live: NavigationService
        ): readonly SurfaceViewpoint[] => {
            let field = fields.get(live)
            if (field === undefined) {
                const map = source(id)
                const area = surface(id)
                if (map === undefined || area === undefined) {
                    return []
                }
                field = new CartographyViewpoints(
                    id,
                    seed(),
                    live,
                    map,
                    area.drawing,
                    plants().filter((node) => node.locationId === id)
                )
                fields.set(live, field)
            }
            return field.for(actor)
        },
        rooms: (id: string): readonly CartographyRoomDefinition[] => {
            const cached = rooms.get(id)
            if (cached !== undefined) {
                return cached
            }
            const map = source(id)
            if (map === undefined) {
                return []
            }
            const floorRooms = readCartographyRooms(
                id,
                map,
                secretDefinitions(id)
            )
            rooms.set(id, floorRooms)
            return floorRooms
        },
    }
}

function readCartographyRooms(
    id: string,
    map: TiledMap,
    secrets: readonly DungeonSecretDefinition[]
): CartographyRoomDefinition[] {
    const ordinary = [
        ...map.layers
            .filter(
                ({ name }) =>
                    name === 'Dungeon rooms' || name === 'Dungeon chambers'
            )
            .flatMap(({ objects }) => objects ?? []),
    ]
        .filter(({ type }) => type === 'room')
        .map((room, index) => ({
            id: `${id}:room:${String(index + 1)}`,
            bounds: toTileBounds(map, room),
        }))
    const hidden = secrets.flatMap(({ id: secretId, cartographyRooms }) =>
        (cartographyRooms ?? []).map((bounds, index) => ({
            id: `${secretId}:room:${String(index + 1)}`,
            bounds,
            secretId,
            secret: true as const,
        }))
    )
    return [...ordinary, ...hidden]
}

function toTileBounds(
    map: TiledMap,
    room: WorldObjectBounds
): WorldObjectBounds {
    return {
        x: room.x / map.tilewidth,
        y: room.y / map.tileheight,
        width: room.width / map.tilewidth,
        height: room.height / map.tileheight,
    }
}

/** Use the innermost known room when a walled chamber is nested inside a hall. */
export function cartographyRoomAt(
    location: LocationState,
    position: Vector2
): CartographyRoom | undefined {
    const { navigation, cartographyRooms, secrets } = location
    const tile = navigation.worldToTile(position)
    if (navigation.isSolidTile(tile)) {
        return undefined
    }
    let room: CartographyRoomDefinition | undefined
    let area = Infinity
    for (const candidate of cartographyRooms ?? []) {
        const { bounds, secretId } = candidate
        const size = bounds.width * bounds.height
        if (
            size < area &&
            containsBuildingPoint(bounds, tile) &&
            (secretId === undefined ||
                secrets?.snapshot.some(({ id }) => id === secretId) === true)
        ) {
            room = candidate
            area = size
        }
    }
    if (room === undefined) {
        return undefined
    }
    const { id, bounds, secret } = room
    return { id, bounds, ...(secret === undefined ? {} : { secret }) }
}

export function cartographyRoomViewpoint(
    location: LocationState,
    room: CartographyRoom
): CartographySurveyPoint | undefined {
    const { navigation } = location
    const { grid } = navigation
    const { x, y, width, height } = room.bounds
    const centerX = x + (width - 1) / 2
    const centerY = y + (height - 1) / 2
    let bestDistance = Infinity
    let viewpoint: CartographySurveyPoint | undefined
    for (let row = Math.ceil(y); row < y + height; row++) {
        for (let column = Math.ceil(x); column < x + width; column++) {
            const distance = (column - centerX) ** 2 + (row - centerY) ** 2
            const cell = row * grid.width + column
            if (
                distance >= bestDistance ||
                grid.dungeonHazardCells?.has(cell) === true ||
                grid.openDungeonHoles?.has(cell) === true
            ) {
                continue
            }
            const position = navigation.tileToWorld({ x: column, y: row })
            if (cartographyRoomAt(location, position)?.id === room.id) {
                bestDistance = distance
                viewpoint = { id: room.id, position }
            }
        }
    }
    return viewpoint
}
