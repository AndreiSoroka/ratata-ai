import { createHash, randomUUID } from 'node:crypto'

import {
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    type DungeonSize,
    GRID_SIZE,
    ironMineLocation,
    type MapSummary,
    REGION_NAME,
    WORLD_LOCATION_DEFINITIONS,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import { debugDungeonDefinitions } from '../../../../scripts/generate-debug-dungeons.mjs'
import { generateDebugSurface } from '../../../../scripts/generate-debug-map.mjs'
import type { DungeonSpikesDefinition } from '../../../../scripts/generate-dungeon-features.mjs'
import {
    type DungeonFloorDefinition,
    generateDungeonRegion,
} from '../../../../scripts/generate-dungeons.mjs'
import type { CityLayoutStyle } from '../../../../scripts/generate-map.mjs'
import { createAdventureResourceNodes } from './adventureResourceData'
import type { AdventureServiceOptions } from './adventureWorld'
import { createCartographyWorld } from './cartographyWorld'
import {
    debugHerbNodes,
    debugRegionName,
    debugSurfaceDefinition,
} from './debugWorldData'
import {
    buildDungeonFloorMaps,
    type DungeonCollapseLookup,
    type DungeonEncounterLookup,
} from './dungeonCollapseData'
import {
    type DungeonSecretDefinition,
    dungeonSecretLayer,
    readDungeonSecrets,
} from './dungeonSecretData'
import { readHarvestSources } from './harvestData'
import { configuredMapRoot } from './mapFiles'
import { NavigationService } from './navigation'
import { buildGrid, readTiledMap, type TiledMap } from './navigationGrid'
import { serverEpoch } from './serverEpoch'
import { readWorldObjects } from './worldObjectData'
import { surfaceMap } from './worldSurfaceMap'

export interface WorldMapOptions {
    seed?: string
    epoch?: string
    mapRoot?: string
    cityStyle?: CityLayoutStyle
    profile?: 'standard' | 'debug'
}

export interface WorldMapAsset {
    body: string
    revision: string
}

export interface DungeonLocationDefinition extends WorldLocationDefinition {
    biome: 'dungeon'
    dungeonSize: DungeonSize
    dungeonId: string
    floor: number
    floorCount: number
    surfaceLocationId: string
}

interface Entry extends WorldMapAsset {
    source: TiledMap
    navigation: NavigationService
}

export function resolveWorldSeed(seed?: string): string {
    if (seed === undefined) {
        return randomUUID()
    }
    if (seed.trim().length === 0 || seed.length > 256 || seed.includes('\0')) {
        throw new Error('GAME_WORLD_SEED must contain 1–256 characters')
    }
    return seed
}

/** One immutable authored map per location; mutable gameplay state lives in room services. */
export class WorldMaps {
    public readonly seed: string
    public readonly epoch: string
    public readonly profile: NonNullable<WorldMapOptions['profile']>
    public readonly surfaceLocations: readonly WorldLocationDefinition[]
    public readonly surfaceGridSize: number
    public readonly regionName: string
    public readonly dungeons: readonly DungeonLocationDefinition[]
    public readonly collapseDefinitions: DungeonCollapseLookup
    public readonly spikeDefinitions: (
        locationId: string
    ) => readonly DungeonSpikesDefinition[]
    public readonly dungeonEncounters: DungeonEncounterLookup
    private readonly entries = new Map<string, Entry>()
    private readonly secrets = new Map<string, DungeonSecretDefinition[]>()
    private plants?: AdventureResourceNode[]
    private readonly cartography = createCartographyWorld(
        (id) => this.entries.get(id)?.source,
        (id) => this.navigation(id, { fresh: true }),
        (id) => this.surfaceLocations.find((surface) => surface.id === id),
        (id) => this.secrets.get(id) ?? [],
        () => this.seed,
        () => this.groundPlants()
    )

    public readonly cartographySurface = this.cartography.surface
    public readonly cartographyViewpoints = this.cartography.viewpoints
    public readonly cartographyRooms = this.cartography.rooms

    public constructor(options: WorldMapOptions = {}) {
        this.seed = resolveWorldSeed(options.seed)
        this.epoch = options.epoch ?? serverEpoch
        if (!/^[a-zA-Z0-9_-]{1,100}$/u.test(this.epoch)) {
            throw new Error('Invalid world epoch')
        }
        this.profile = options.profile ?? 'standard'
        const debug = this.profile === 'debug'
        const debugSurface = debug ? debugSurfaceDefinition() : undefined
        this.surfaceLocations =
            debugSurface === undefined
                ? WORLD_LOCATION_DEFINITIONS
                : [debugSurface]
        this.surfaceGridSize = debug ? 1 : GRID_SIZE
        this.regionName = debug ? debugRegionName : REGION_NAME
        const dungeons =
            debugSurface === undefined
                ? this.addStandardSurface(options)
                : this.addDebugSurface(debugSurface)
        const {
            floors,
            collapseDefinitions,
            spikeDefinitions,
            dungeonEncounters,
        } = buildDungeonFloorMaps(dungeons, this.seed, this.regionName, debug)
        this.collapseDefinitions = collapseDefinitions
        this.spikeDefinitions = spikeDefinitions
        this.dungeonEncounters = dungeonEncounters
        this.dungeons = floors.map(({ definition, map }) =>
            this.addFloor(definition, map)
        )
    }

    private addDebugSurface(definition: WorldLocationDefinition) {
        const dungeons = debugDungeonDefinitions(definition.id)
        this.add(
            definition.id,
            generateDebugSurface(definition, dungeons, this.regionName)
        )
        return dungeons
    }

    private addStandardSurface({
        cityStyle,
        mapRoot = configuredMapRoot(),
    }: WorldMapOptions) {
        const generated = mapRoot === undefined
        const dungeons = generated
            ? generateDungeonRegion(this.seed, this.surfaceLocations)
            : []
        const mine = generated ? ironMineLocation(this.seed) : undefined
        for (const definition of this.surfaceLocations) {
            const { id } = definition
            const dungeonEntrance = dungeons.find(
                (dungeon) => dungeon.surfaceLocationId === id
            )
            this.add(
                id,
                surfaceMap(
                    definition,
                    cityStyle,
                    this.seed,
                    mapRoot,
                    dungeonEntrance,
                    id === mine
                )
            )
        }
        return dungeons
    }

    private addFloor(
        dungeon: DungeonFloorDefinition,
        map: TiledMap
    ): DungeonLocationDefinition {
        const surface = this.surfaceLocations.find(
            ({ id }) => id === dungeon.surfaceLocationId
        )
        if (surface === undefined) {
            throw new Error(
                `Unknown dungeon surface: ${dungeon.surfaceLocationId}`
            )
        }
        this.add(dungeon.id, map)
        return {
            id: dungeon.id,
            name: dungeon.name,
            biome: 'dungeon',
            dungeonSize: dungeon.size,
            dungeonId: dungeon.dungeonId,
            floor: dungeon.floor,
            floorCount: dungeon.floorCount,
            column: surface.column,
            row: surface.row,
            dangerLevel: dungeon.dangerLevel,
            surfaceLocationId: surface.id,
        }
    }

    private add(id: string, value: unknown): void {
        const map = readTiledMap(value)
        const secrets = readDungeonSecrets(map, id)
        if (secrets.length > 0) {
            this.secrets.set(id, secrets)
        }
        const source = {
            ...map,
            layers: map.layers.filter(
                ({ name }) => name !== dungeonSecretLayer
            ),
            // Publishing the world seed would let players reconstruct unopened rooms.
            ...(map.properties !== undefined && {
                properties: map.properties.filter(
                    ({ name, value }) =>
                        name !== 'dungeonProfile' &&
                        name !== 'roadSeed' &&
                        (name !== 'generationSeed' || value !== this.seed)
                ),
            }),
        }
        const body = JSON.stringify(source)
        const revision = createHash('sha256').update(body).digest('hex')
        const asset: MapSummary['asset'] = {
            url: `/world/maps/${this.epoch}/${id}.json`,
            revision,
        }
        const navigation = new NavigationService({
            ...buildGrid(id, source),
            asset,
        })
        this.entries.set(id, { source, body, revision, navigation })
    }

    public secretDefinitions(
        locationId: string
    ): readonly DungeonSecretDefinition[] | undefined {
        return this.secrets.get(locationId)
    }

    public navigation(
        locationId: string,
        options: { fresh?: boolean } = {}
    ): NavigationService {
        const entry = this.entries.get(locationId)
        if (entry === undefined) {
            throw new Error(`Unknown world map: ${locationId}`)
        }
        if (options.fresh === true) {
            return new NavigationService({
                ...buildGrid(locationId, entry.source),
                asset: entry.navigation.summary.asset,
            })
        }
        return entry.navigation
    }

    public asset(epoch: string, locationId: string): WorldMapAsset | undefined {
        const entry =
            epoch === this.epoch ? this.entries.get(locationId) : undefined
        return entry === undefined
            ? undefined
            : { body: entry.body, revision: entry.revision }
    }

    private groundPlants(): AdventureResourceNode[] {
        this.plants ??=
            this.profile === 'debug'
                ? debugHerbNodes(this.navigation(CENTER_LOCATION_ID))
                : createAdventureResourceNodes(
                      (id) => this.navigation(id),
                      this.seed
                  )
        return this.plants
    }

    public adventureData(): Pick<
        AdventureServiceOptions,
        'resourceNodes' | 'worldObjects'
    > {
        return {
            resourceNodes: [
                ...structuredClone(this.groundPlants()),
                ...[...this.entries].flatMap(([id, entry]) =>
                    readHarvestSources(entry.source, id)
                ),
            ],
            worldObjects: [...this.entries].flatMap(([id, entry]) =>
                readWorldObjects(entry.source, id)
            ),
        }
    }
}
