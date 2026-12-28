import type { CartographySurfaceDrawing } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { contours } from './cartographyContours'
import { bridgeFootprints } from './cartographyDrawing'
import { overviewRoads, surfaceStamps } from './cartographySymbols'

function overviewMarker(drawing: CartographySurfaceDrawing) {
    return surfaceStamps(drawing, 'overview')[0]
}

const crossing: CartographySurfaceDrawing = {
    width: 40,
    height: 30,
    road: [
        ...Array.from({ length: 40 }, (_, x) => 15 * 40 + x),
        ...Array.from({ length: 30 }, (_, y) => y * 40 + 20),
    ],
    symbols: [],
    trees: [],
    water: [],
}

it('finds a single deck per crossing in both directions from the visible masks', () => {
    const horizontal = Array.from(
        { length: 5 * 3 },
        (_, i) => (6 + Math.floor(i / 5)) * 40 + 7 + (i % 5)
    )
    const vertical = Array.from(
        { length: 3 * 10 },
        (_, i) => (9 + Math.floor(i / 3)) * 40 + 25 + (i % 3)
    )
    const water = [...horizontal, ...vertical, 1, 2]
    const road = [...horizontal, ...vertical, 7, 8]
    expect(bridgeFootprints({ ...crossing, water, road: road.reverse() })).toEqual([
        { x: 25, y: 9, width: 3, height: 10 },
        { x: 7, y: 6, width: 5, height: 3 },
    ])
    expect(bridgeFootprints({ ...crossing, water, road: [7, 8] })).toEqual([])
})

it('keeps a landmark at its actual position when clear and off the road at a junction', () => {
    const mine = { kind: 'mine' as const, x: 34, y: 8 }
    expect(overviewMarker({ ...crossing, symbols: [mine] })).toEqual({
        name: 'mine',
        x: 34,
        y: 8,
        size: 6,
    })
    const water = [12 * crossing.width + 17]
    const marker = overviewMarker({ ...crossing, water, symbols: [{ ...mine, x: 20, y: 15 }] })!
    expect(marker.name).toBe('mine')
    for (const cell of [...crossing.road, ...water]) {
        const dx = Math.abs((cell % crossing.width) + 0.5 - marker.x)
        const dy = Math.abs(Math.floor(cell / crossing.width) + 0.5 - marker.y)
        expect(Math.max(dx, dy)).toBeGreaterThan(marker.size / 2)
    }
})

const width = 96
function rectangle(x: number, y: number, w: number, h: number) {
    return Array.from({ length: w * h }, (_, i) => (y + Math.floor(i / w)) * width + x + (i % w))
}

// Narrow clearings like river-summer's map-1-4 and map-3-4. There is ample
// space for a full-size symbol on the opposite side of the road.
it.each([
    { kind: 'ruins', x: 65.5, y: 20.5, bank: 15, road: 25 },
    { kind: 'dungeon', x: 81.5, y: 30.5, bank: 19, road: 31 },
] as const)(
    'shrinks the $kind marker instead of moving it across the road',
    ({ kind, x, y, bank, road }) => {
        const marker = overviewMarker({
            width,
            height: 80,
            symbols: [{ kind, x, y }],
            trees: [],
            water: rectangle(40, bank - 6, 56, 6),
            road: rectangle(40, road, 56, 3),
        })!
        expect(marker.size).toBeLessThan(16)
        expect(Math.hypot(marker.x - x, marker.y - y)).toBeLessThanOrEqual(8)
        expect(marker.y - marker.size / 2).toBeGreaterThanOrEqual(bank)
        expect(marker.y + marker.size / 2).toBeLessThanOrEqual(road)
    }
)

it('keeps a corner landmark within the sheet and within one original radius', () => {
    const mine = { kind: 'mine' as const, x: 95.5, y: 0.5 }
    const marker = overviewMarker({
        width,
        height: 80,
        symbols: [mine],
        trees: [],
        road: [],
        water: [],
    })!
    expect(Math.hypot(marker.x - mine.x, marker.y - mine.y)).toBeLessThanOrEqual(8)
    expect(marker.x + marker.size / 2).toBeLessThanOrEqual(width)
    expect(marker.y - marker.size / 2).toBeGreaterThanOrEqual(0)
})

it('uses the exact fractional location when clear or when no nearby opening exists', () => {
    const mine = { kind: 'mine' as const, x: 35.5, y: 32 }
    const drawing = { width, height: 80, symbols: [mine], trees: [], road: [], water: [] }
    expect(overviewMarker(drawing)).toEqual({ name: 'mine', x: 35.5, y: 32, size: 16 })
    expect(overviewMarker({ ...drawing, road: rectangle(25, 22, 21, 21) })).toEqual({
        name: 'mine',
        x: 35.5,
        y: 32,
        size: 8,
    })
})

it('locates the forest sign in the densest grove without showing individual tree cells', () => {
    const grove = Array.from({ length: 36 }, (_, i) => (5 + Math.floor(i / 6)) * 40 + 4 + (i % 6))
    const stamps = surfaceStamps({ ...crossing, trees: [25, 29, ...grove] }, 'overview')
    expect(stamps).toHaveLength(1)
    expect(stamps[0]).toMatchObject({ x: 7, y: 8 })
    expect(overviewMarker(crossing)).toBeUndefined()
})

it.each(['overview', 'detail', 'miniature'] as const)(
    'places the town beside the junction on the %s map',
    (mode) => {
        const town = { kind: 'town' as const, x: 21, y: 16 }
        const water = [11 * 40 + 24]
        const [stamp] = surfaceStamps({ ...crossing, water, symbols: [town] }, mode)
        expect(stamp?.name).toBe('town')
        for (const cell of [...crossing.road, ...water]) {
            const dx = Math.abs((cell % crossing.width) + 0.5 - stamp!.x)
            const dy = Math.abs(Math.floor(cell / crossing.width) + 0.5 - stamp!.y)
            expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(stamp!.size / 2 + 0.5 - 1e-6)
        }
    }
)

it('preserves mines, descents and ruins on one sheet without duplicating buildings', () => {
    const house = { kind: 'building' as const, x: 68, y: 27 }
    const stamps = surfaceStamps(
        {
            width,
            height: 80,
            trees: [],
            water: [],
            road: [],
            symbols: [
                { kind: 'dungeon', x: 16, y: 20 },
                { kind: 'mine', x: 32, y: 60 },
                { kind: 'ruins', x: 60, y: 57 },
                house,
                house,
            ],
        },
        'overview'
    )
    expect(stamps.map((s) => s.name).sort()).toEqual(['house', 'mine', 'ruins', 'tower'])
})

it.each(['overview', 'miniature', 'detail'] as const)(
    'leaves room for adjacent mine and dungeon signs on the %s map',
    (mode) => {
        const stamps = surfaceStamps(
            {
                width,
                height: 80,
                trees: [],
                water: [],
                road: [],
                symbols: [
                    { kind: 'dungeon', x: 12.5, y: 39.5 },
                    { kind: 'mine', x: 8.5, y: 38 },
                ],
            },
            mode
        )
        const [mine, dungeon] = stamps
        expect(stamps.map((s) => s.name)).toEqual(['mine', 'tower'])
        expect(
            Math.max(Math.abs(mine!.x - dungeon!.x), Math.abs(mine!.y - dungeon!.y))
        ).toBeGreaterThanOrEqual((mine!.size + dungeon!.size) / 2)
    }
)

it('keeps a tower inside the narrow gap between two streets and shows separate ruins on the minimap', () => {
    const stamps = surfaceStamps(
        {
            width,
            height: 80,
            trees: [],
            water: [],
            road: [...rectangle(0, 39, 96, 3), ...rectangle(0, 48, 96, 2)],
            symbols: [
                { kind: 'dungeon', x: 26.5, y: 47.5 },
                { kind: 'ruins', x: 18, y: 15 },
                { kind: 'ruins', x: 72, y: 63 },
            ],
        },
        'miniature'
    )
    const tower = stamps[0]!
    expect(stamps.map((s) => s.name)).toEqual(['tower', 'ruins', 'ruins'])
    expect(tower.y - tower.size / 2).toBeGreaterThanOrEqual(42)
    expect(tower.y + tower.size / 2).toBeLessThanOrEqual(48)
})

it('keeps bends and crossings when simplifying town paving', () => {
    const town = {
        ...crossing,
        road: [...crossing.road, 14 * 40 + 12],
        symbols: [{ kind: 'town' as const, x: 20, y: 15 }],
    }
    expect(overviewRoads(town)).toEqual(crossing.road)
    expect(overviewRoads({ ...town, water: [14 * 40 + 12] })).toEqual(town.road)
    const offset = [...town.road, 14 * 40]
    expect(overviewRoads({ ...town, road: offset })).toEqual(offset)
    expect(overviewRoads({ ...town, symbols: [] })).toEqual(town.road)
})

it('traces outer banks and holes once, including diagonal contacts and row boundaries', () => {
    const donut = [0, 1, 2, 40, 42, 80, 81, 82]
    const rings = contours(crossing, [...donut, 123, 39, 39])
    expect(rings.map((r) => r.length).sort((a, b) => a - b)).toEqual([4, 4, 4, 12])
    expect(contours(crossing, [])).toEqual([])
})
