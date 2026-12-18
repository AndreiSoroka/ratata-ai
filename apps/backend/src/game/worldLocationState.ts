import {
    CENTER_LOCATION_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
    GRID_SIZE,
    REGION_NAME,
    type WorldLocation,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import type { DungeonFloorPointReport } from '../../../../scripts/generate-dungeon-features.mjs'
import { seededRoll } from '../../../../scripts/generate-dungeons.mjs'
import type { CartographyRoomDefinition } from './cartographyWorld'
import type { CorpseWallet } from './corpseWallet'
import { debugChests } from './debugWorldData'
import { DungeonCollapse } from './dungeonCollapse'
import { selectDungeonCryDoor } from './dungeonDoorCry'
import { DungeonSecrets } from './dungeonSecrets'
import { DungeonSpikes } from './dungeonSpikes'
import { loadNavigationService, NavigationService } from './navigation'
import type { PondSlimes } from './pondSlimes'
import { WorldInventory } from './worldInventory'
import type { WorldMaps } from './worldMaps'

export interface LocationState {
    description: WorldLocation
    inventory: WorldInventory
    navigation: NavigationService
    secrets?: DungeonSecrets
    pondSlimes?: PondSlimes
    collapses?: readonly DungeonCollapse[]
    spikes?: readonly DungeonSpikes[]
    dungeonPointReport?: DungeonFloorPointReport & {
        unassignedBonusPoints: number
    }
    cryDoorId?: string
    cartographyRooms?: readonly CartographyRoomDefinition[]
}

type LocationDefinition = WorldLocationDefinition &
    Pick<WorldLocation, 'dungeonId' | 'floor'>

export function createLocationState(
    definition: LocationDefinition,
    center: NavigationService,
    wallet: CorpseWallet | undefined,
    maps: WorldMaps | undefined,
    realNow?: () => number
): LocationState {
    const { id } = definition
    const navigation = navigationForLocation(definition, center, maps)
    const definitions = maps?.secretDefinitions(id)
    const dungeon = createDungeonState(maps, id, navigation)
    const cryDoorId = selectDungeonCryDoor(
        navigation,
        maps?.seed ?? id,
        definition.floor
    )
    const inventory = locationInventory(
        definition,
        navigation,
        wallet,
        maps,
        realNow
    )
    return {
        description: {
            ...definition,
            columns: maps?.surfaceGridSize ?? GRID_SIZE,
            rows: maps?.surfaceGridSize ?? GRID_SIZE,
            regionName: maps?.regionName ?? REGION_NAME,
            map: { ...navigation.summary, id },
        },
        inventory,
        ...(definitions === undefined
            ? {}
            : {
                  secrets: new DungeonSecrets(
                      definitions,
                      navigation,
                      inventory,
                      realNow
                  ),
              }),
        ...dungeon,
        ...(cryDoorId === undefined ? {} : { cryDoorId }),
        navigation,
    }
}

function locationInventory(
    { id, biome, dungeonId }: LocationDefinition,
    navigation: NavigationService,
    wallet: CorpseWallet | undefined,
    maps: WorldMaps | undefined,
    realNow: (() => number) | undefined
): WorldInventory {
    const procedural = dungeonId === DEBUG_PROCEDURAL_CAVE_ID
    const loot =
        procedural && maps !== undefined
            ? seededRoll(`${maps.seed}:${id}:chests`)
            : undefined
    return new WorldInventory(
        navigation,
        id,
        wallet,
        loot === undefined ? undefined : () => loot(2 ** 32) / 2 ** 32,
        biome === 'dungeon',
        maps?.profile === 'debug' && !procedural
            ? debugChests(navigation, (realNow ?? Date.now)())
            : undefined,
        realNow
    )
}

function createDungeonState(
    maps: WorldMaps | undefined,
    id: string,
    navigation: NavigationService
): Pick<
    LocationState,
    'collapses' | 'spikes' | 'dungeonPointReport' | 'cartographyRooms'
> {
    if (maps === undefined) {
        return {}
    }
    const collapses = maps.collapseDefinitions(id)
    const spikes = maps.spikeDefinitions(id)
    const { dungeonEncounters } = maps
    const hazardCells = dungeonEncounters.hazardCells(id)
    if (hazardCells !== undefined) {
        navigation.grid.dungeonHazardCells = hazardCells
    }
    const points = dungeonEncounters.pointReport(id)
    return {
        cartographyRooms: maps.cartographyRooms(id),
        ...(points === undefined
            ? {}
            : {
                  dungeonPointReport: {
                      ...points,
                      unassignedBonusPoints: points.bonusPoints,
                  },
              }),
        ...(collapses.length === 0
            ? {}
            : {
                  collapses: collapses.map(
                      (collapse) => new DungeonCollapse(collapse, navigation)
                  ),
              }),
        ...(spikes.length === 0
            ? {}
            : {
                  spikes: spikes.map(
                      (plate) => new DungeonSpikes(plate, navigation)
                  ),
              }),
    }
}

function navigationForLocation(
    { id, biome }: WorldLocationDefinition,
    center: NavigationService,
    maps: WorldMaps | undefined
): NavigationService {
    if (id === CENTER_LOCATION_ID) {
        return center
    }
    if (maps !== undefined) {
        return maps.navigation(id, { fresh: biome === 'dungeon' })
    }
    return center.grid.id === 'map1' || center.grid.id === CENTER_LOCATION_ID
        ? loadNavigationService(id)
        : new NavigationService({ ...center.grid, id })
}
