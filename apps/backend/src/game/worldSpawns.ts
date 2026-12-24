import {
    encounterDifficulty,
    GRAVE_MAX_LIVING,
    type WorldLocation,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    createDungeonFatZombie,
    createDungeonFatZombies,
} from './dungeonFatZombies'
import { createDungeonSkeletons } from './dungeonSkeletons'
import type { DebugCombatSpawns } from './dungeonSpawnData'
import { graveChildTile } from './encounterPlacement'
import type { NavigationService } from './navigation'
import { initializeSlimeStars } from './slimeProgression'
import { createSkeleton, createSlimeAt, type SpawnedCharacter } from './spawns'
import { initialWolves, wolfHabitat } from './wildlifeSpawns'

const skeletonTiles = [
    { x: 60, y: 36 },
    { x: 58, y: 38 },
    { x: 57, y: 49 },
]

export interface LocationEnemy extends SpawnedCharacter {
    graveSourceId?: string
}

export function createLocationEnemies(
    navigation: NavigationService,
    location: WorldLocationDefinition &
        Pick<WorldLocation, 'dungeonSize' | 'floor'>,
    worldSeed = 'authored-test-world'
): LocationEnemy[] {
    const debugSpawns = navigation.grid.debugCombatSpawns
    if (debugSpawns !== undefined) {
        return createDebugCombatEnemies(navigation, debugSpawns, worldSeed)
    }
    if (location.dungeonSize !== undefined) {
        return [
            ...createDungeonSkeletons(navigation, location.dungeonSize),
            ...createDungeonFatZombies(navigation, location.floor, worldSeed),
        ]
    }
    return createSurfaceEnemies(navigation, location, worldSeed)
}

function createSurfaceEnemies(
    navigation: NavigationService,
    location: WorldLocationDefinition,
    worldSeed: string
): LocationEnemy[] {
    if (wolfHabitat(navigation, location)) {
        return initialWolves(navigation, location, worldSeed)
    }
    const difficulty = encounterDifficulty(location.dangerLevel)
    const result: LocationEnemy[] = []
    const graves = navigation.grid.encounters?.graves ?? []
    const reserveRevival = navigation.grid.encounters?.ashRefuge !== undefined
    // Keep the original odd-numbered skeleton slots. Ponds own the remaining slots.
    for (const [index, tile] of skeletonTiles
        .slice(0, Math.ceil(difficulty.enemyCount / 2))
        .entries()) {
        const suffix = `_${location.id}${index === 0 ? '' : `_${String(index * 2 + 1)}`}`
        const occupied = result.map(({ character }) => character.position)
        let spawn: LocationEnemy
        const source = graves[index % graves.length]
        if (source !== undefined) {
            if (
                result.filter((entry) => entry.graveSourceId === source.id)
                    .length >= GRAVE_MAX_LIVING
            ) {
                continue
            }
            const sourceTile = graveChildTile(navigation, source, occupied)
            if (sourceTile === undefined) {
                continue
            }
            spawn = {
                ...createSkeleton(
                    navigation,
                    suffix,
                    sourceTile,
                    'none',
                    reserveRevival
                ),
                graveSourceId: source.id,
            }
        } else {
            spawn = createSkeleton(navigation, suffix, tile)
        }
        applyEncounterDifficulty(spawn.character, location)
        result.push(spawn)
    }
    return result
}

function createDebugCombatEnemies(
    navigation: NavigationService,
    spawns: DebugCombatSpawns,
    worldSeed: string
): LocationEnemy[] {
    const { id } = navigation.grid
    const { skeleton, fatZombie, slime, unarmedSkeleton } = spawns
    const skeletonTile = navigation.worldToTile(skeleton)
    const unarmedTile = navigation.worldToTile(unarmedSkeleton)
    if (
        [skeleton, fatZombie, slime, unarmedSkeleton].some((position) =>
            navigation.isSolidTile(navigation.worldToTile(position))
        )
    ) {
        throw new Error(`Dungeon enemy inside a wall in ${id}`)
    }
    return [
        createSkeleton(navigation, `_${id}_1`, skeletonTile),
        // The first tier of dungeon fat zombies normally appears on floor two.
        createDungeonFatZombie(navigation, fatZombie, 2, worldSeed, 1),
        createSlimeAt(navigation, slime, `_${id}_1`),
        createSkeleton(
            navigation,
            `_${id}_2`,
            unarmedTile,
            'automatic',
            false,
            true,
            null
        ),
    ]
}

export function applyEncounterDifficulty(
    character: GameCharacter,
    location: WorldLocationDefinition
): void {
    character.tags.add(`danger.${String(location.dangerLevel)}`)
    initializeSlimeStars(character, location.dangerLevel)
}
