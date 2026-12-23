import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    GRID_SIZE,
    ironMineLocation,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import {
    cartographyCell,
    cartographyRoomAt,
} from '../src/game/cartographyWorld'
import { readTiledMap } from '../src/game/navigationGrid'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'
import { waterComponents } from './waterComponents'

function surveyedEdges(maps: WorldMaps, id: string) {
    const asset = maps.asset(maps.epoch, id)
    const drawing = maps.cartographySurface(id)?.drawing
    const { width, height, roads, solid, surfaces } = maps.navigation(id).grid
    assert(
        asset !== undefined && drawing !== undefined && roads !== undefined,
        id
    )
    const map = readTiledMap(JSON.parse(asset.body))
    const terrain = map.layers.find(
        ({ name }) => name === 'Paths and ponds'
    )?.data
    assert(terrain !== undefined, id)
    const firstGid = (name: string) => {
        const tileset = map.tilesets?.find(
            ({ source }) => source?.endsWith(`/${name}.json`) === true
        )
        assert(tileset !== undefined, name)
        return tileset.firstgid
    }
    const water = firstGid('water')
    const walls = firstGid('walls')
    const paving = firstGid('paving')
    expect(drawing).toMatchObject({ width, height })
    assert.deepEqual(
        drawing.water,
        terrain.flatMap((gid, cell) =>
            gid >= water && gid < walls ? [cell] : []
        ),
        id
    )
    assert.deepEqual(
        drawing.road,
        terrain.flatMap((gid, cell) =>
            roads.has(cell) || gid === paving ? [cell] : []
        ),
        id
    )
    const wet = new Set(drawing.water)
    const paved = new Set(drawing.road)
    const decks = map.layers.find(({ name }) => name === 'Bridges')?.data ?? []
    assert.deepEqual(
        decks.flatMap((gid, cell) => (gid > 0 ? [cell] : [])),
        drawing.water.filter((cell) => paved.has(cell)),
        `${id} visible bridges`
    )
    for (const cell of wet) {
        const label = `${id} water at ${String(cell)}`
        const bridge = (decks[cell] ?? 0) > 0
        assert.equal(solid[cell], !bridge, label)
        assert.equal(roads.has(cell), bridge, label)
        if (bridge) {
            assert.equal(surfaces?.[cell], 'wood', label)
        }
    }

    function strip(
        length: number,
        index: (offset: number, depth: number) => number
    ) {
        return Array.from({ length: 4 }, (_, depth) => {
            const road: number[] = []
            const water: number[] = []
            for (let offset = 0; offset < length; offset++) {
                const cell = index(offset, depth)
                assert.equal(
                    solid[cell],
                    wet.has(cell),
                    `${id} edge at ${String(cell)}`
                )
                if (wet.has(cell)) {
                    water.push(offset)
                }
                if (paved.has(cell)) {
                    road.push(offset)
                }
            }
            assert(
                !water.includes(Math.floor(length / 2)),
                `${id} dry crossing`
            )
            return { road, water }
        })
    }
    return {
        north: strip(width, (x, depth) => depth * width + x),
        south: strip(width, (x, depth) => (height - 1 - depth) * width + x),
        west: strip(height, (y, depth) => y * width + depth),
        east: strip(height, (y, depth) => y * width + width - 1 - depth),
    }
}

function checkRiverBanks(
    river: ReadonlySet<number>,
    bridges: ReadonlySet<number>,
    width: number,
    height: number,
    label: string
) {
    const x = (cell: number) => cell % width
    const y = (cell: number) => Math.floor(cell / width)
    const horizontal =
        new Set([...river].map(x)).size > new Set([...river].map(y)).size
    const across = horizontal ? y : x
    const sections = [...Map.groupBy(river, horizontal ? x : y)]
        .sort(([a], [b]) => a - b)
        .map(([position, cells]) => {
            const offsets = cells.map(across)
            const low = Math.min(...offsets)
            const high = Math.max(...offsets)
            const deck = cells.filter((cell) => bridges.has(cell))
            if (deck.length > 0) {
                // A bridge spans the whole channel, away from the wide lakes.
                assert.equal(deck.length, cells.length, label)
                assert(cells.length >= 5 && cells.length <= 7, label)
            }
            return {
                position,
                low,
                high,
                width: cells.length,
                bridge: deck.length > 0,
            }
        })
    const openStart = sections[0]?.position === 0
    const openEnd =
        sections.at(-1)?.position === (horizontal ? width : height) - 1
    assert(!(openStart && openEnd), `${label} has no source lake`)

    // Measure a sustained widening at each inland end, clear of the narrow channel.
    function lake(end: typeof sections) {
        const start = end.findIndex((section) => section.width >= 9)
        assert(start >= 0 && start <= 6, `${label} missing terminal lake`)
        const widths = end
            .slice(start, start + 7)
            .map((section) => section.width)
        assert(
            Math.min(...widths) >= 9 && Math.max(...widths) >= 11,
            `${label} narrow lake (${widths.join(', ')})`
        )
        return start
    }
    const first = openStart ? 0 : lake(sections)
    const last = sections.length - (openEnd ? 0 : lake(sections.toReversed()))
    const channel = sections.slice(first, last)
    let lanes = 0
    for (const [index, section] of channel.entries()) {
        const previous = channel[index - 1]
        const at = `${label} at ${String(section.position)}`
        assert.equal(section.high - section.low + 1, section.width, at)
        assert(section.width >= 5, at)
        if (section.bridge) {
            lanes++
        } else if (lanes > 0) {
            assert.equal(lanes, 3, `${at} bridge lanes`)
            lanes = 0
        }
        if (previous !== undefined) {
            const overlap =
                Math.min(previous.high, section.high) -
                Math.max(previous.low, section.low) +
                1
            assert(overlap >= 4, `${at} pinched channel`)
        }
    }
    assert.equal(lanes, 0, `${label} bridge at river end`)
}

function checkRiverCourse(maps: WorldMaps) {
    const { width, height } = maps.navigation(CENTER_LOCATION_ID).grid
    const stride = GRID_SIZE * width
    const water = new Map<number, string>()
    const bridges = new Set<number>()
    for (const { id, column, row } of maps.surfaceLocations) {
        const drawing = maps.cartographySurface(id)?.drawing
        assert(drawing !== undefined)
        const roads = new Set(drawing.road)
        for (const cell of drawing.water) {
            const x = column * width + (cell % width)
            const y = row * height + Math.floor(cell / width)
            const index = y * stride + x
            water.set(index, id)
            if (roads.has(cell)) {
                bridges.add(index)
            }
        }
    }

    // Trace the continuous channel, including the water hidden by each deck.
    const bodies = waterComponents(stride, water.keys())
    const rivers = bodies.filter((body) =>
        [...body].some((cell) => bridges.has(cell))
    )
    expect(rivers).toHaveLength(2)
    for (const river of rivers) {
        const locations = new Set([...river].map((cell) => water.get(cell)))
        expect(locations.size).toBeGreaterThanOrEqual(3)
        checkRiverBanks(
            river,
            bridges,
            stride,
            GRID_SIZE * height,
            [...locations].join(', ')
        )
    }
}

function checkRegionalConnections(maps: WorldMaps) {
    const edges = new Map(
        maps.surfaceLocations.map(
            ({ id }) => [id, surveyedEdges(maps, id)] as const
        )
    )
    const graph = new Map<string, string[]>()
    let pairs = 0
    for (const [id, exits] of edges) {
        const connected: string[] = []
        graph.set(id, connected)
        for (const [side, opposite] of [
            ['north', 'south'],
            ['east', 'west'],
            ['south', 'north'],
            ['west', 'east'],
        ] as const) {
            const neighbor = worldLocationNeighbor(id, side)
            const label = `${id}/${side}`
            const strip = exits[side]
            const edge = strip[0]
            assert(edge !== undefined)
            if (neighbor === undefined) {
                for (const row of strip) {
                    expect(row.road, label).toEqual([])
                }
                continue
            }
            if (side === 'east' || side === 'south') {
                pairs++
                expect(strip, label).toEqual(edges.get(neighbor.id)?.[opposite])
            }
            for (const row of strip) {
                expect(row.road, label).toEqual(edge.road)
            }
            if (edge.road.length > 0) {
                expect(edge.road, label).toHaveLength(3)
                connected.push(neighbor.id)
            }
        }
    }
    expect(pairs).toBe(2 * GRID_SIZE * (GRID_SIZE - 1))
    expect(graph.get(CENTER_LOCATION_ID)).toHaveLength(4)
    expect([...graph.values()].some((links) => links.length === 1)).toBe(true)
    const reachable = new Set([CENTER_LOCATION_ID])
    for (const id of reachable) {
        for (const neighbor of graph.get(id) ?? []) {
            reachable.add(neighbor)
        }
    }
    expect(reachable).toEqual(new Set(edges.keys()))
}

// Include both lake-to-lake rivers and mouths at the outer boundary.
it.each(['survey-sunset', 'survey-sunrise', 'fortifications-browser-2026'])(
    'matches roads, bridges and waterways and reaches all four viewpoints from a real exit for %s',
    (seed) => {
        const maps = new WorldMaps({ seed })
        checkRegionalConnections(maps)
        checkRiverCourse(maps)
        for (const { id } of maps.surfaceLocations) {
            const surface = maps.cartographySurface(id)
            assert(surface !== undefined)
            expect(new Set(surface.points.map((point) => point.id)).size).toBe(
                4
            )
            const navigation = maps.navigation(id)
            const { width, height, tileWidth, tileHeight } = navigation.grid
            const start = surface.drawing.road.find((cell) => {
                const x = cell % width
                const y = Math.floor(cell / width)
                return x === 0 || y === 0 || x === width - 1 || y === height - 1
            })
            assert(start !== undefined, id)
            const origin = navigation.tileToWorld({
                x: start % width,
                y: Math.floor(start / width),
            })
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
