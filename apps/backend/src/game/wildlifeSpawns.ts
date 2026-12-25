import {
    encounterDifficulty,
    FARM_LOCATION_ID,
    FARM_PLOTS,
    FARM_SUPPLY_CHESTS,
    GENERATED_NPC_ID_PREFIXES,
    GENERATED_NPC_NAMES,
    type Vector2,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import { GameCharacter } from './character'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { mobSeed, type SpawnedCharacter } from './spawns'
import { distanceToTravelZone } from './travelZone'
import { wildlifeBehavior } from './wildlifeBehavior'
import { createWildlifeController } from './wildlifeController'
import { WORKER_REQUEST_RADIUS } from './workerRequestData'

export type WildSpecies = 'wolf' | 'hare'

export const WILDLIFE_POLICY = {
    wolf: {
        growthMs: 10 * 60_000,
        arrivalMinMs: 30 * 60_000,
        arrivalMaxMs: 90 * 60_000,
        extraCapacity: 1,
    },
    hare: {
        growthMs: 4 * 60_000,
        arrivalMinMs: 15 * 60_000,
        arrivalMaxMs: 30 * 60_000,
        initial: 4,
        capacity: 6,
    },
    retryMs: 1_000,
} as const

export function wolfHabitat(
    navigation: NavigationService,
    location: WorldLocationDefinition
): boolean {
    return (
        location.dangerLevel > 0 &&
        location.biome !== 'dungeon' &&
        location.biome !== 'city' &&
        navigation.grid.encounters?.ashRefuge === undefined &&
        navigation.grid.dungeonPassages?.some(
            ({ direction }) => direction === 'down'
        ) !== true
    )
}

export function initialWolfCount(location: WorldLocationDefinition): number {
    return Math.ceil(encounterDifficulty(location.dangerLevel).enemyCount / 2)
}

// Both species share a clearing with enough separation to graze outside a wolf's reach.
const sites = {
    wolf: [
        [0, 0],
        [2, 1],
        [-1, 2],
        [1, -2],
    ],
    hare: [
        [6, -2],
        [-6, -2],
        [3, 7],
        [-4, 7],
        [0, -6],
        [8, 3],
    ],
} as const

// Keep each pack and its grazing grounds together, with a different clearing per map.
const packDepth = Math.max(...sites.wolf.map(([, offset]) => offset))
const clearings = [
    [0.58, 0.44],
    [0.68, 0.68],
    [0.34, 0.32],
    [0.375, 0.75],
] as const

// The farmer arrives from the south. Keep the pack north of the entire
// approach, even when it roams the full search radius around its home.
function farmClearingLimit(
    navigation: NavigationService,
    location: WorldLocationDefinition
): number {
    if (
        location.id !== FARM_LOCATION_ID ||
        !wolfHabitat(navigation, location)
    ) {
        return Infinity
    }
    const northEdge = Math.min(
        ...[...FARM_PLOTS, ...FARM_SUPPLY_CHESTS].map(
            ({ position }) => position.y
        )
    )
    const roamTiles = Math.max(
        wildlifeBehavior.wolfPatrolTiles,
        wildlifeBehavior.huntTiles
    )
    return (
        northEdge -
        WORKER_REQUEST_RADIUS -
        roamTiles * navigation.grid.tileWidth
    )
}

function wildlifePosition(
    navigation: NavigationService,
    species: WildSpecies,
    index: number,
    occupied: readonly Vector2[],
    seed: string | undefined,
    southLimit: number
): Vector2 | undefined {
    const { width, height, tileWidth } = navigation.grid
    const large = width >= 64 && height >= 64
    const margin = large ? 9 : 1
    const [dx, dy] = sites[species][index % sites[species].length] ?? [0, 0]
    const number =
        large && seed !== undefined
            ? mobSeed(`${seed}:${navigation.grid.id}`, 31847) % clearings.length
            : 0
    const [x, y] = clearings[number] ?? clearings[0]
    const farmRow = Math.floor(southLimit / navigation.grid.tileHeight)
    const endRow =
        species === 'wolf'
            ? Math.min(height - margin, farmRow)
            : height - margin
    const preferred = {
        x: Math.floor(width * x) + dx,
        y: Math.min(Math.floor(height * y), farmRow - 1 - packDepth) + dy,
    }
    const start = navigation.findWalkableTileNear(
        large ? { x: 42, y: 46 } : { x: 1, y: 1 }
    )
    if (start === undefined) {
        return undefined
    }
    const origin = navigation.tileToWorld(start)
    const tile = navigation.findWalkableTileNear(preferred, (candidate) => {
        if (
            candidate.x < margin ||
            candidate.y < margin ||
            candidate.x >= width - margin ||
            candidate.y >= endRow
        ) {
            return false
        }
        const point = navigation.tileToWorld(candidate)
        return (
            navigation.surfaceAt(point) === 'grass' &&
            (!large || distance(origin, point) > 8 * tileWidth) &&
            occupied.every((other) => distance(other, point) >= 24) &&
            navigation.grid.dungeonPassages?.some(
                (zone) => distanceToTravelZone(point, zone) <= 2 * tileWidth
            ) !== true &&
            (navigation.hasLineOfSight(origin, point) ||
                navigation.findPathWorld(origin, point).length > 0)
        )
    })
    return tile === undefined ? undefined : navigation.tileToWorld(tile)
}

export function createWildAnimal(
    navigation: NavigationService,
    location: WorldLocationDefinition,
    species: WildSpecies,
    sequence: number,
    occupied: readonly Vector2[],
    seed?: string,
    spawnedAt?: number
): SpawnedCharacter | undefined {
    const position = wildlifePosition(
        navigation,
        species,
        sequence - 1,
        occupied,
        seed,
        farmClearingLimit(navigation, location)
    )
    if (position === undefined) {
        return undefined
    }
    return createWildAnimalAt(location, species, sequence, position, spawnedAt)
}

export function createWildAnimalAt(
    location: WorldLocationDefinition,
    species: WildSpecies,
    sequence: number,
    position: Vector2,
    spawnedAt?: number
): SpawnedCharacter {
    const id = `${GENERATED_NPC_ID_PREFIXES[species]}_${location.id}_${String(sequence)}`
    const character = new GameCharacter({
        id,
        nickname: GENERATED_NPC_NAMES[species][0],
        archetype: species,
        controllerKind: 'mob1',
        faction: species === 'wolf' ? 'monsters' : 'wildlife',
        spawnPosition: position,
        locationId: location.id,
        mortal: true,
        revivable: false,
        respawnPolicy: 'none',
        ...(spawnedAt === undefined ? {} : { spawnedAt }),
    })
    character.tags.add(`danger.${String(location.dangerLevel)}`)
    return {
        character,
        controller: createWildlifeController(species, mobSeed(id, 31847)),
    }
}

export function initialWolves(
    navigation: NavigationService,
    location: WorldLocationDefinition,
    seed?: string
): SpawnedCharacter[] {
    const wolves: SpawnedCharacter[] = []
    const occupied = (navigation.grid.encounters?.graves ?? []).map(
        (grave) => grave.position
    )
    const count = initialWolfCount(location)
    for (let i = 1; i <= count; i++) {
        const wolf = createWildAnimal(
            navigation,
            location,
            'wolf',
            i,
            occupied,
            seed
        )
        if (wolf === undefined) {
            break
        }
        wolves.push(wolf)
        occupied.push(wolf.character.position)
    }
    return wolves
}
