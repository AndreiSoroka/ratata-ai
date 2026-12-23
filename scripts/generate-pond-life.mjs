import { recordProp } from './generate-depth.mjs'
import {
    isWaterTile,
    pondAnchor,
    waterPonds,
} from './generate-pond-interactions.mjs'

const firstLilyGid = 448
const firstWaterDecorationGid = 454
const firstWaterRockGid = 466

export const pondDecorationTilesets = [
    {
        firstgid: firstLilyGid,
        source: 'tilesets/MysticWoods/water-lilies.json',
    },
    {
        firstgid: firstWaterDecorationGid,
        source: 'tilesets/MysticWoods/water-decorations.json',
    },
    {
        firstgid: firstWaterRockGid,
        source: 'tilesets/MysticWoods/water-rocks.json',
    },
]

const plantTiles = [
    firstLilyGid,
    firstLilyGid + 3,
    firstWaterDecorationGid + 2,
    firstLilyGid + 1,
    firstLilyGid + 4,
    firstLilyGid + 2,
    firstLilyGid + 5,
]

/** Place independent foreground props on open water and mark their exact ponds. */
export function placePondPlants(ctx, selectPonds) {
    const { width, terrain, structures, objects } = ctx
    const living = new Set()
    for (const cells of selectPonds(waterPonds(ctx))) {
        const sites = cells.filter((cell) => {
            const x = cell % width
            return (
                x > 0 &&
                x < width - 1 &&
                !ctx.roads?.[cell] &&
                !structures[cell] &&
                !objects[cell] &&
                [
                    cell - width - 1,
                    cell - width,
                    cell - width + 1,
                    cell - 1,
                    cell + 1,
                    cell + width - 1,
                    cell + width,
                    cell + width + 1,
                ].every((neighbor) => isWaterTile(terrain[neighbor]))
            )
        })
        const count = Math.min(
            plantTiles.length,
            Math.floor(cells.length / 16) + 1,
            sites.length
        )
        if (count === 0) continue
        for (let index = 0; index < count; index += 1) {
            const cell =
                sites[Math.floor(((index + 0.5) * sites.length) / count)]
            const tile = plantTiles[index]
            objects[cell] = tile
            recordProp(
                ctx,
                cell % width,
                Math.floor(cell / width),
                1,
                1,
                [tile],
                'pond plants',
                undefined,
                true
            )
        }
        const remainingSites = sites.filter((cell) => !objects[cell])
        const rock = remainingSites[Math.floor(remainingSites.length / 2)]
        if (rock !== undefined) {
            objects[rock] = firstWaterRockGid
            recordProp(
                ctx,
                rock % width,
                Math.floor(rock / width),
                1,
                1,
                [firstWaterRockGid],
                'water rock',
                undefined,
                true
            )
        }
        living.add(pondAnchor(cells[0], width))
    }
    return living
}
