import fs from 'node:fs'
import path from 'node:path'

import {
    CENTER_LOCATION_ID,
    WESTERN_RUINS_LOCATION_ID,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import type { DungeonDefinition } from '../../../../scripts/generate-dungeons.mjs'
import {
    type CityLayoutStyle,
    generateCity,
    generateWorldMap,
} from '../../../../scripts/generate-map.mjs'

export function surfaceMap(
    definition: WorldLocationDefinition,
    cityStyle: CityLayoutStyle | undefined,
    seed: string,
    mapRoot: string | undefined,
    dungeonEntrance: DungeonDefinition | undefined,
    ironMine: boolean
): unknown {
    const { id } = definition
    if (id === CENTER_LOCATION_ID) {
        return generateCity(seed, cityStyle, dungeonEntrance)
    }
    if (mapRoot !== undefined) {
        return JSON.parse(
            fs.readFileSync(path.join(mapRoot, `${id}.json`), 'utf8')
        )
    }
    return generateWorldMap(definition, {
        roadSeed: seed,
        ...(id === WESTERN_RUINS_LOCATION_ID ? { ashRefugeSeed: seed } : {}),
        ...(dungeonEntrance === undefined ? {} : { dungeonEntrance }),
        ironMine,
    })
}
