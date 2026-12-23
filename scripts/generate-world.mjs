import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    CENTER_LOCATION_ID,
    WESTERN_RUINS_LOCATION_ID,
    WORLD_LOCATION_DEFINITIONS,
} from '../contracts/src/world.ts'
import { generateWorldMap } from './generate-map.mjs'
import { writeGroundTilesets } from './generate-ground.mjs'

// CC0 Kenney Tiny Town and existing Mystic Woods artwork, arranged deterministically. Regenerate with:
// node scripts/generate-world.mjs
// Regenerate one authored location (and its alias): --location map-2-2
const generationArguments = process.argv.slice(2)
const selectedLocation = generationArguments[1]
if (
    generationArguments.length !== 0 &&
    (generationArguments.length !== 2 ||
        generationArguments[0] !== '--location' ||
        !WORLD_LOCATION_DEFINITIONS.some(
            (entry) => entry.id === selectedLocation
        ))
) {
    throw new Error(
        'Usage: generate-world.mjs [--location <world-location-id>]'
    )
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mapRoot = path.join(root, 'apps/frontend/public/game/map')
const width = 96
const height = 80

function tileset(name, image, columns, rows) {
    return {
        columns,
        image,
        imageheight: rows * 16,
        imagewidth: columns * 16,
        margin: 0,
        name,
        spacing: 0,
        tilecount: columns * rows,
        tiledversion: '1.11.2',
        tileheight: 16,
        tilewidth: 16,
        type: 'tileset',
        version: '1.10',
    }
}

for (const [name, image, columns, rows, frameMs] of [
    ['plains', 'tilesets/plains.png', 6, 12],
    ['water', 'tilesets/water1.png', 6, 4],
    ['water-lilies', 'tilesets/water_lillies.png', 6, 1],
    ['water-decorations', 'tilesets/water_decorations.png', 6, 2],
    ['water-rocks', 'objects/rock_in_water_01-sheet.png', 6, 1, 200],
    ['walls', 'tilesets/walls/walls.png', 8, 8],
    ['objects', 'objects/objects.png', 16, 13],
]) {
    fs.writeFileSync(
        path.join(mapRoot, `tilesets/MysticWoods/${name}.json`),
        JSON.stringify(
            {
                ...tileset(
                    name,
                    `../../assets/MysticWoods/${image}`,
                    columns,
                    rows
                ),
                ...(frameMs === undefined
                    ? {}
                    : {
                          tiles: [
                              {
                                  id: 0,
                                  animation: Array.from(
                                      { length: columns },
                                      (_, tileid) => ({
                                          duration: frameMs,
                                          tileid,
                                      })
                                  ),
                              },
                          ],
                      }),
            },
            null,
            2
        ) + '\n'
    )
}

fs.writeFileSync(
    path.join(mapRoot, 'tilesets/KenneyTinyTown/town.json'),
    JSON.stringify(
        tileset(
            'Kenney Tiny Town',
            '../../assets/KenneyTinyTown/tilemap_packed.png',
            12,
            11
        ),
        null,
        2
    ) + '\n'
)

fs.mkdirSync(path.join(mapRoot, 'tilesets/KenneyTinyFarm'), { recursive: true })
fs.writeFileSync(
    path.join(mapRoot, 'tilesets/KenneyTinyFarm/farm.json'),
    JSON.stringify(
        tileset(
            'Kenney Tiny Farm',
            '../../assets/KenneyTinyFarm/tilemap_packed.png',
            12,
            11
        ),
        null,
        2
    ) + '\n'
)

writeGroundTilesets(mapRoot)

const worldSeed = process.env.GAME_WORLD_SEED
for (const definition of WORLD_LOCATION_DEFINITIONS) {
    const { id } = definition
    if (selectedLocation && id !== selectedLocation) continue
    const options = {}
    if (worldSeed) {
        if (id === CENTER_LOCATION_ID) options.seed = worldSeed
        else options.roadSeed = worldSeed
        if (id === WESTERN_RUINS_LOCATION_ID) options.ashRefugeSeed = worldSeed
    }
    const map = generateWorldMap(definition, options)
    const data = JSON.stringify(map) + '\n'
    fs.writeFileSync(path.join(mapRoot, `${id}.json`), data)
    if (id === CENTER_LOCATION_ID)
        fs.writeFileSync(path.join(mapRoot, 'map1.json'), data)
    console.info(`${id}: ${width}×${height} tiles`)
}
