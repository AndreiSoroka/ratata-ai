import fs from 'node:fs'
import path from 'node:path'

import {
    CENTER_LOCATION_ID,
    WESTERN_RUINS_LOCATION_ID,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import type { DungeonDefinition } from '../../../../scripts/generate-dungeons.mjs'
import {
    generateCity,
    generateWorldMap,
} from '../../../../scripts/generate-map.mjs'
import type { WorldMapOptions } from './worldMaps'

export function surfaceMap(
    definition: WorldLocationDefinition,
    options: WorldMapOptions,
    seed: string,
    mapRoot: string,
    dungeonEntrance: DungeonDefinition | undefined,
    ironMine: boolean
): unknown {
    const { id } = definition
    if (id === CENTER_LOCATION_ID) {
        return generateCity(seed, options.cityStyle, dungeonEntrance)
    }
    if (
        ironMine ||
        dungeonEntrance !== undefined ||
        (id === WESTERN_RUINS_LOCATION_ID && options.mapRoot === undefined)
    ) {
        return generateWorldMap(definition, {
            ...(id === WESTERN_RUINS_LOCATION_ID
                ? { ashRefugeSeed: seed }
                : {}),
            ...(dungeonEntrance === undefined ? {} : { dungeonEntrance }),
            ironMine,
        })
    }
    return JSON.parse(fs.readFileSync(path.join(mapRoot, `${id}.json`), 'utf8'))
}
