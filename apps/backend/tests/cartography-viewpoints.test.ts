import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    type PlotPiece,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { PlotTerrain } from '../src/game/plotTerrain'
import { syncResourceObstacles } from '../src/game/resourcePlacement'
import { WorldMaps } from '../src/game/worldMaps'

const location = CENTER_LOCATION_ID
const maps = new WorldMaps({ seed: 'personal-viewpoints', profile: 'debug' })

function fixture() {
    const navigation = maps.navigation(location, { fresh: true })
    const { width, height, tileWidth, tileHeight } = navigation.grid
    const actor = { id: 'first' }
    const points = (owner = actor) =>
        maps.cartographyViewpoints(location, owner, navigation)
    const southwest = ({ position }: { position: Vector2 }) => {
        const { x, y } = navigation.worldToTile(position)
        return x < width / 2 && y >= height / 2
    }
    const rectangle = (x: number, y: number, w: number, h: number) => ({
        x: x * tileWidth,
        y: y * tileHeight,
        width: w * tileWidth,
        height: h * tileHeight,
    })
    return { navigation, points, southwest, rectangle }
}

it('reproduces personal flags by identity and spreads them across each quarter', () => {
    const { navigation, points } = fixture()
    const first = points()
    const second = points({ id: 'second' })
    const positions = (flags: typeof first) =>
        new Set(flags.map((point) => point.position))
    expect(positions(first)).not.toEqual(positions(second))
    expect(points({ id: 'first' })).toEqual(first)
    expect(fixture().points()).toEqual(first)

    const { width, height } = navigation.grid
    const samples = Array.from({ length: 32 }, (_, index) =>
        points({ id: `cartographer-${String(index)}` }).map(({ position }) =>
            navigation.worldToTile(position)
        )
    ).flat()
    const quarters = Map.groupBy(
        samples,
        ({ x, y }) => Number(x >= width / 2) + 2 * Number(y >= height / 2)
    )
    const span = (values: number[]) => Math.max(...values) - Math.min(...values)
    expect(quarters.size).toBe(4)
    for (const tiles of quarters.values()) {
        expect(tiles).toHaveLength(32)
        expect(span(tiles.map(({ x }) => x))).toBeGreaterThan(width / 4)
        expect(span(tiles.map(({ y }) => y))).toBeGreaterThan(height / 4)
    }
})

it('keeps the same initial positions when a distant obstacle changes the candidate count', () => {
    const { points, navigation, rectangle } = fixture()
    const initial = points()
    const other = points({ id: 'second' }).find(({ position }) =>
        initial.every(
            (point) =>
                Math.hypot(
                    point.position.x - position.x,
                    point.position.y - position.y
                ) >
                4 * navigation.grid.tileWidth
        )
    )
    assert(other !== undefined)
    const tile = navigation.worldToTile(other.position)
    navigation.setResourceObstacles([rectangle(tile.x, tile.y, 1, 1)])
    expect(points({ id: 'first' })).toEqual(initial)
})

it('moves a flag clear of a planted canopy even when the trunk is outside its square', () => {
    const { points, navigation, rectangle, southwest } = fixture()
    const initial = points()
    const flag = initial.find(southwest)
    assert(flag !== undefined)
    const { x, y } = navigation.worldToTile(flag.position)
    syncResourceObstacles(location, navigation, [
        {
            id: 'planted',
            kind: 'wood',
            source: 'tree',
            phase: 'ready',
            locationId: location,
            remaining: 8,
            position: navigation.tileToWorld({ x, y: y + 3 }),
            collisionBounds: rectangle(x - 1, y + 2, 3, 2),
        },
    ])
    expect(navigation.isSolidTile({ x, y: y + 1 })).toBe(false)
    expect(points().map(({ id }) => id)).not.toContain(flag.id)
    expect(points()).toHaveLength(4)
})

it('moves only the isolated flag when a wall encloses the clear 3×3 square', () => {
    const { navigation, points, southwest, rectangle } = fixture()
    const initial = points()
    const flag = initial.find(southwest)
    assert(flag !== undefined)
    const { x, y } = navigation.worldToTile(flag.position)
    navigation.setResourceObstacles([
        rectangle(x - 2, y - 2, 5, 1),
        rectangle(x - 2, y + 2, 5, 1),
        rectangle(x - 2, y - 1, 1, 3),
        rectangle(x + 2, y - 1, 1, 3),
    ])
    const updated = points()
    const moved = updated.find(southwest)
    assert(moved !== undefined)
    expect(moved.recordId).toBe(flag.recordId)
    expect(moved.id).not.toBe(flag.id)
    expect(moved.position).not.toEqual(flag.position)
    expect(updated.filter((point) => point !== moved)).toEqual(
        initial.filter((point) => point !== flag)
    )
})

it('moves a flag away from a walkable garden bed touching only a diagonal neighbor', () => {
    const { navigation, points, southwest } = fixture()
    const flag = points().find(southwest)
    assert(flag !== undefined)
    const { x, y } = navigation.worldToTile(flag.position)
    const terrain = new PlotTerrain(navigation)
    const bed: PlotPiece = { kind: 'farm', id: 'bed', x: 0, y: 0 }
    terrain.change(
        {
            id: 'garden',
            locationId: location,
            x: x + 1,
            y: y + 1,
            marker: navigation.tileToWorld({ x: x + 2, y: y + 2 }),
            revision: 1,
            blueprint: {
                version: 1,
                name: 'Garden',
                width: 3,
                height: 3,
                pieces: [bed],
            },
            built: [bed],
            canEdit: true,
            canWork: true,
            stock: {},
            remaining: {},
            complete: true,
            paused: false,
            plannerName: 'Gardener',
            level: 1,
        },
        bed,
        true
    )
    expect(navigation.isSolidTile({ x: x + 1, y: y + 1 })).toBe(false)
    const moved = points().find((point) => point.recordId === flag.recordId)
    assert(moved !== undefined)
    const tile = navigation.worldToTile(moved.position)
    expect(tile.x < x || tile.x > x + 4 || tile.y < y || tile.y > y + 4).toBe(
        true
    )
})

it('falls back to other quarters and hides unavailable flags until space returns', () => {
    const { navigation, points, southwest, rectangle } = fixture()
    const { width, height } = navigation.grid
    const initial = points()
    const records = (flags: typeof initial) =>
        new Set(flags.map((point) => point.recordId))
    navigation.setResourceObstacles([
        rectangle(2, height / 2 + 1, width / 2 - 3, height / 2 - 3),
    ])
    const relocated = points()
    expect(relocated.some(southwest)).toBe(false)
    expect(records(relocated)).toEqual(records(initial))
    navigation.setResourceObstacles([rectangle(2, 2, width - 4, height - 4)])
    expect(points()).toEqual([])
    navigation.setResourceObstacles([])
    expect(records(points())).toEqual(records(initial))
})
