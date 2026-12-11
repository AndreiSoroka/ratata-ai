import assert from 'node:assert/strict'

import {
    CARTOGRAPHY_STARS,
    type CartographyFloor,
    type CartographyRoom,
    CENTER_LOCATION_ID,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { emptyCartographyMap } from '../src/game/cartographyDocument'
import { CartographyField } from '../src/game/cartographyField'
import { CartographyTrail } from '../src/game/cartographyTrail'
import {
    cartographyRoomAt,
    cartographyRoomViewpoint,
} from '../src/game/cartographyWorld'
import { createItemInstance } from '../src/game/inventory'
import { WorldLocations } from '../src/game/worldLocations'
import type { LocationState } from '../src/game/worldLocationState'
import { WorldMaps } from '../src/game/worldMaps'
import { dungeonPassageDestination } from '../src/game/worldPassages'
import { chestHero } from './chestTestHelpers'

it.each([false, true])(
    'publishes a hidden room and only connects it if the route was continuous (gap: %s)',
    (gap) => {
        const maps = new WorldMaps({
            profile: 'debug',
            seed: 'cartography-trail',
        })
        const world = new WorldLocations(
            maps.navigation(CENTER_LOCATION_ID),
            undefined,
            maps
        )
        const field = new CartographyField(
            maps,
            (id) => world.get(id),
            () => undefined
        )
        const actor = chestHero('Surveyor')
        actor.inventory.push(
            createItemInstance('map_paper'),
            createItemInstance('quill'),
            createItemInstance('map_ink')
        )
        const location = world.get('dungeon-debug-shallow')
        actor.locationId = location.description.id
        const ordinary = location.cartographyRooms?.find(
            ({ secret }) => secret !== true
        )
        const hidden = location.cartographyRooms?.find(
            ({ secret }) => secret === true
        )
        assert(
            ordinary !== undefined &&
                hidden?.secretId !== undefined &&
                location.secrets !== undefined
        )

        field.learn(actor)
        actor.position = location.navigation.tileToWorld({
            x: hidden.bounds.x + Math.floor(hidden.bounds.width / 2),
            y: hidden.bounds.y + Math.floor(hidden.bounds.height / 2),
        })
        expect(field.view(actor).surveys).toEqual([])
        actor.position = roomPoint(location, ordinary.id)
        field.start(
            actor,
            { type: 'cartography', action: 'sketch', pointId: ordinary.id },
            1000
        )
        field.advance(2000)
        expect(
            actor.progression.constellations.opened.has(
                CARTOGRAPHY_STARS.dungeon
            )
        ).toBe(true)
        const sheet = field.view(actor).maps[0]
        assert(sheet !== undefined)
        expect(sheet.floors[0]?.rooms.map(({ id }) => id)).toEqual([
            ordinary.id,
        ])
        expect(sheet.floors[0]?.roomCount).toBe(1)
        expect(sheet.floors[0]?.corridors).toEqual([])

        expect(location.secrets.damage(hidden.secretId, 1)).toBe(true)
        const target = roomPoint(location, hidden.id)
        const path = location.navigation.findPathWorld(actor.position, target)
        expect(path.length).toBeGreaterThan(1)
        for (const [index, to] of path.entries()) {
            const from = actor.position
            actor.position = to
            if (!gap || index !== Math.floor(path.length / 2)) {
                field.routes.travelTrail(actor, location, [{ from, to }])
            }
        }
        expect(field.view(actor).maps[0]?.floors[0]).toEqual(sheet.floors[0])
        expect(field.view(actor).surveys).toEqual([
            { id: hidden.id, position: target, recordedOn: [] },
        ])
        field.start(
            actor,
            {
                type: 'cartography',
                action: 'sketch',
                pointId: hidden.id,
                mapId: sheet.instanceId,
            },
            3000
        )
        field.advance(4000)
        const floor = field.view(actor).maps[0]?.floors[0]
        assert(floor !== undefined)
        expect(floor.roomCount).toBe(2)
        expect(floor.rooms).toHaveLength(2)
        expect(floor.corridors.length > 0).toBe(!gap)
    }
)

it('records a traversed shortcut once and adds it to the sheet when both landings are drawn', () => {
    const maps = new WorldMaps({ seed: 'dungeon-halls-2849' })
    const world = new WorldLocations(
        maps.navigation(CENTER_LOCATION_ID),
        undefined,
        maps
    )
    const shortcuts = maps.dungeons.flatMap(({ id }) =>
        (world.get(id).navigation.grid.dungeonPassages ?? [])
            .filter(({ skipsFloor }) => skipsFloor === true)
            .map((passage) => ({ id, passage }))
    )
    const shortcut = shortcuts[0]
    assert(shortcut !== undefined)
    const from = world.get(shortcut.id)
    const to = world.get(shortcut.passage.destinationLocationId)
    const inverse = dungeonPassageDestination(
        shortcut.passage,
        from.description.id,
        to.navigation
    )
    assert(inverse !== undefined && from.description.dungeonId !== undefined)
    const startRoom =
        cartographyRoomAt(from, shortcut.passage.arrival) ??
        cartographyRoomAt(from, shortcut.passage.position)
    const endRoom =
        cartographyRoomAt(to, inverse.arrival) ??
        cartographyRoomAt(to, inverse.position)
    assert(startRoom !== undefined && endRoom !== undefined)
    const map = emptyCartographyMap(
        maps.epoch,
        from.description.dungeonId,
        'dungeon',
        'Cave',
        'Surveyor'
    )
    map.floors.push(drawnFloor(from, startRoom))
    const trail = new CartographyTrail()
    trail.cross(shortcut.passage, from, to)
    expect(trail.apply(map)).toBe(false)
    expect(map.stairs).toEqual([])

    map.floors.push(drawnFloor(to, endRoom))
    expect(trail.apply(map)).toBe(true)
    expect(map.stairs).toMatchObject([
        {
            from: { locationId: from.description.id, roomId: startRoom.id },
            to: { locationId: to.description.id, roomId: endRoom.id },
        },
    ])
    trail.cross(inverse, to, from)
    expect(trail.apply(map)).toBe(false)
    expect(map.stairs).toHaveLength(1)
})

function drawnFloor(
    location: LocationState,
    room: CartographyRoom
): CartographyFloor {
    const { grid } = location.navigation
    return {
        id: location.description.id,
        floor: location.description.floor ?? 1,
        width: grid.width,
        height: grid.height,
        roomCount: 1,
        rooms: [room],
        corridors: [],
    }
}

function roomPoint(location: LocationState, roomId: string): Vector2 {
    const room = location.cartographyRooms?.find(({ id }) => id === roomId)
    assert(room !== undefined)
    const flag = cartographyRoomViewpoint(location, room)
    assert(flag !== undefined)
    return flag.position
}
