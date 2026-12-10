import type {
    CartographyRoom,
    Vector2,
    WorldLocationDefinition,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'

import {
    type CartographySurface,
    createCartographySurface,
} from './cartographySurface'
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
    seed: () => string
) {
    const surfaces = new Map<string, CartographySurface>()
    const rooms = new Map<string, CartographyRoomDefinition[]>()
    return {
        surface: (id: string): CartographySurface | undefined => {
            const cached = surfaces.get(id)
            if (cached !== undefined) {
                return cached
            }
            const map = source(id)
            const surfaceDefinition = definition(id)
            if (map === undefined || surfaceDefinition === undefined) {
                return undefined
            }
            const surface = createCartographySurface(
                surfaceDefinition,
                map,
                navigation(id),
                seed()
            )
            surfaces.set(id, surface)
            return surface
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
