import type { GameRoomOptions } from '../ai/roomAi'
import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import type { CompanionService } from './companions'
import type { CharacterController } from './controllers'
import { registerDungeonSpringSlimes } from './dungeonSpringSlimes'
import { createItemInstance } from './inventory'
import type { NavigationService } from './navigation'
import { resolveNpcIdentitySeed } from './npcIdentityProfiles'
import { resolveNpcSpeechSeed } from './npcSpeechProfiles'
import { bindPondSlimes } from './pondSlimes'
import { bindBoneSkeletonSpawns } from './roomBoneSkeletons'
import { bindCityActivationSpawns } from './roomCityActivationSpawns'
import { bindDungeonSecretGuards } from './roomDungeonSecrets'
import type { RoomLife } from './roomLife'
import { spawnRoomCharacters } from './roomSpawns'
import { SAVVA_ID } from './savvaTerritory'
import { WildlifePopulations } from './wildlifePopulations'
import { WorldLocations } from './worldLocations'

export function createRoomWorld(
    navigation: NavigationService,
    adventure: AdventureService,
    options: GameRoomOptions
): WorldLocations {
    const { realNow } = adventure
    const world = new WorldLocations(
        navigation,
        adventure,
        options.worldMaps,
        realNow
    )
    if (options.worldMaps?.profile === 'debug') {
        for (const [itemId, quantity] of [
            ['grain', 27],
            ['wood', 20],
        ] as const) {
            adventure.economy.depositWarehouseMaterials(
                CENTER_LOCATION_ID,
                [createItemInstance(itemId, quantity)],
                itemId,
                realNow()
            )
        }
        adventure.initializeCities({
            seed: 'debug-world',
            initialBellState: 'silent',
        })
        return world
    }
    const seed = options.worldSeed ?? options.worldMaps?.seed
    const { initialBellState } = options
    if (seed !== undefined || initialBellState !== undefined) {
        adventure.initializeCities({
            seed: seed ?? 'authored-test-world',
            ...(initialBellState === undefined ? {} : { initialBellState }),
        })
    }
    return world
}

interface SpawnEnvironment {
    adventure: AdventureService
    world: WorldLocations
    navigation: NavigationService
    characters: Map<string, GameCharacter>
    controllers: Map<string, CharacterController>
    companions: CompanionService
    life: RoomLife
    options: GameRoomOptions
    onRegistered: () => void
    now: () => number
}

export function initializeRoomCharacters(environment: SpawnEnvironment): void {
    const {
        world,
        navigation,
        characters,
        controllers,
        companions,
        adventure,
        options,
    } = environment
    const debug = options.worldMaps?.profile === 'debug'
    const speechSeed = resolveNpcSpeechSeed(options.npcSpeechSeed)
    const identitySeed = resolveNpcIdentitySeed(options.npcIdentitySeed)
    const graves = spawnRoomCharacters(
        world,
        navigation,
        characters,
        controllers,
        companions,
        speechSeed,
        identitySeed,
        adventure.cities,
        options.worldMaps?.seed ?? options.worldSeed,
        debug
    )
    registerDungeonSpringSlimes(world, options.worldMaps, {
        characters,
        controllers,
        companions,
    })
    const savva = characters.get(SAVVA_ID)
    if (savva !== undefined) {
        environment.life.sealHeartAtSpawn(savva)
    }
    const spawnedAt = environment.now()
    world.wildlife = new WildlifePopulations(
        world,
        { characters, controllers, companions },
        spawnedAt,
        options.wildlifeRandom,
        options.worldMaps?.seed ?? options.worldSeed
    )
    for (const character of characters.values()) {
        character.lifeStartedAt = spawnedAt
        character.animationStartedAt = spawnedAt
    }
    bindBoneSkeletonSpawns(world, environment)
    bindPondSlimes(
        world,
        adventure.plotEnvironment.objects,
        environment,
        options.pondSlimeRandom
    )
    bindDungeonSecretGuards(world, environment)
    bindCityActivationSpawns({ ...environment, speechSeed, identitySeed })
    environment.life.registerGraves(graves, environment.now())
}
import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
