import { afterEach, expect, it, vi } from 'vitest'

import type { LoadedTileset } from './tiledMapAssets'
import { renderMap } from './tiledMapRendering'

function atlas(firstgid: number, name: string): LoadedTileset {
    return {
        firstgid,
        image: new Image(),
        tileset: { name, columns: 6, image: '', tilewidth: 16, tileheight: 16 },
    }
}

afterEach(() => vi.restoreAllMocks())

it.each([true, false])('joins the road at both banks only for a visible bridge (%s)', (visible) => {
    const drawImage = vi.fn<CanvasRenderingContext2D['drawImage']>()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage,
    } as unknown as CanvasRenderingContext2D)
    const plains = atlas(38, 'plains')
    const water = atlas(110, 'water')
    const bridge = atlas(3328, 'bridges')
    const width = 11
    const height = 5
    const ground: number[] = []
    const deck: number[] = []
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const river = x >= 3 && x <= 7
            const road = y >= 1 && y <= 3
            ground.push(river ? water.firstgid + 8 : road ? plains.firstgid + 8 : 0)
            deck.push(river && road ? bridge.firstgid : 0)
        }
    }
    renderMap(
        {
            width,
            height,
            tilewidth: 16,
            tileheight: 16,
            layers: [
                { name: 'Paths and ponds', type: 'tilelayer', visible: true, data: ground },
                { name: 'Bridges', type: 'tilelayer', visible, data: deck },
            ],
        },
        [plains, water, bridge]
    )
    // Sample the atlas quarters selected for a tile in the middle of the road.
    const quarters = (sheet: LoadedTileset, column: number) =>
        drawImage.mock.calls
            .filter(
                ([image, , , , , x, y]) =>
                    image === sheet.image &&
                    Math.floor(x / 16) === column &&
                    Math.floor(y / 16) === 2
            )
            .map(([, x, y]) => Math.floor(x / 16) + Math.floor(y / 16) * sheet.tileset.columns)
    expect(quarters(plains, 2)).toEqual(visible ? [8, 8, 8, 8] : [8, 9, 8, 9])
    expect(quarters(plains, 8)).toEqual(visible ? [8, 8, 8, 8] : [7, 8, 7, 8])
    expect(quarters(water, 3)).toEqual([7, 7, 7, 7])
    expect(quarters(water, 4)).toEqual([8, 8, 8, 8])
    expect(quarters(bridge, 4)).toEqual(visible ? [0] : [])
    expect(ground[2 * width + 4]).toBe(water.firstgid + 8)
})
