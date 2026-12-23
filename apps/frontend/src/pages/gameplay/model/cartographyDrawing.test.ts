import type { CartographySurfaceDrawing } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { bridgeFootprints, overviewMarker } from './cartographyDrawing'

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

it('locates the forest sign in the densest grove and keeps the city in the center', () => {
    const grove = Array.from({ length: 36 }, (_, i) => (5 + Math.floor(i / 6)) * 40 + 4 + (i % 6))
    expect(overviewMarker({ ...crossing, trees: [25, 29, ...grove] })).toMatchObject({
        name: 'trees',
        x: 7,
        y: 8,
    })
    expect(
        overviewMarker({ ...crossing, symbols: [{ kind: 'town', x: 21, y: 16 }] })
    ).toMatchObject({
        name: 'houses',
        x: 20,
        y: 15,
    })
    expect(overviewMarker(crossing)).toBeUndefined()
})
