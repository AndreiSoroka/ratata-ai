import assert from 'node:assert/strict'

import { CENTER_LOCATION_ID, ironMineLocation } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import {
    cartographyCell,
    cartographyRoomAt,
} from '../src/game/cartographyWorld'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'

it.each(['survey-sunset', 'survey-sunrise'])(
    'places four distinct outdoor viewpoints reachable from the road network for %s',
    (seed) => {
        const maps = new WorldMaps({ seed })
        for (const { id } of maps.surfaceLocations) {
            const surface = maps.cartographySurface(id)
            assert(surface !== undefined)
            expect(new Set(surface.points.map((point) => point.id)).size).toBe(
                4
            )
            const navigation = maps.navigation(id)
            const { width, height, tileWidth, tileHeight } = navigation.grid
            const start = navigation.findWalkableTileNear({
                x: width / 2,
                y: 0,
            })
            assert(start !== undefined)
            const origin = navigation.tileToWorld(start)
            for (const [index, { position }] of surface.points.entries()) {
                expect(
                    navigation.findPathWorld(origin, position).length
                ).toBeGreaterThan(0)
                for (const prior of surface.points.slice(0, index)) {
                    expect(
                        Math.hypot(
                            (position.x - prior.position.x) / tileWidth,
                            (position.y - prior.position.y) / tileHeight
                        )
                    ).toBeGreaterThanOrEqual(Math.min(width, height) * 0.17)
                }
            }
        }
    }
)

it('draws the generated surface and keeps landmark positions reproducible', () => {
    const seed = 'cartography-drawing'
    const maps = new WorldMaps({ seed })
    const repeat = new WorldMaps({ seed })
    const city = maps.cartographySurface(CENTER_LOCATION_ID)
    assert(city !== undefined)
    expect(city).toEqual(repeat.cartographySurface(CENTER_LOCATION_ID))
    expect(city.drawing.symbols.map(({ kind }) => kind)).toContain('town')
    expect(city.drawing.symbols.map(({ kind }) => kind)).toContain('building')

    const mineId = ironMineLocation(seed)
    const mine = maps.cartographySurface(mineId)
    assert(mine !== undefined)
    expect(mine.drawing.road.length).toBeGreaterThan(0)
    expect(mine.drawing.trees.length).toBeGreaterThan(0)
    expect(mine.drawing.symbols.map(({ kind }) => kind)).toContain('mine')

    const surfaces = maps.surfaceLocations.map(({ id }) => {
        const surface = maps.cartographySurface(id)
        assert(surface !== undefined)
        return surface.drawing
    })
    expect(surfaces.some((surface) => surface.water.length > 0)).toBe(true)
    expect(
        surfaces.some((surface) =>
            surface.symbols.some(({ kind }) => kind === 'dungeon')
        )
    ).toBe(true)
    expect(
        surfaces.some((surface) =>
            surface.symbols.some(({ kind }) => kind === 'ruins')
        )
    ).toBe(true)
    for (const { width, height, road, water, trees } of surfaces) {
        expect(
            [...road, ...water, ...trees].every(
                (index) => index >= 0 && index < width * height
            )
        ).toBe(true)
    }
})

it('keeps secret room boundaries off the public map and uses them only after opening the wall', () => {
    const maps = new WorldMaps({ seed: 'survey-debug', profile: 'debug' })
    expect(maps.cartographySurface(CENTER_LOCATION_ID)?.points).toHaveLength(4)
    const floorId = 'dungeon-debug-shallow'
    const world = new WorldLocations(
        maps.navigation(CENTER_LOCATION_ID),
        undefined,
        maps
    )
    const floor = world.get(floorId)
    const hiddenRoom = maps
        .cartographyRooms(floorId)
        .find(({ secret }) => secret)
    assert(hiddenRoom?.secretId !== undefined && floor.secrets !== undefined)
    const { bounds } = hiddenRoom
    const position = floor.navigation.tileToWorld({
        x: bounds.x + Math.floor(bounds.width / 2),
        y: bounds.y + Math.floor(bounds.height / 2),
    })
    expect(maps.asset(maps.epoch, floorId)?.body).not.toContain(
        'cartographyRooms'
    )
    expect(cartographyRoomAt(floor, position)).toBeUndefined()
    expect(floor.secrets.damage(hiddenRoom.secretId, 1)).toBe(true)
    expect(cartographyRoomAt(floor, position)).toEqual({
        id: hiddenRoom.id,
        bounds,
        secret: true,
    })
    const tile = floor.navigation.worldToTile(position)
    expect(cartographyCell(floor.navigation, position)).toBe(
        tile.y * floor.navigation.grid.width + tile.x
    )
})
