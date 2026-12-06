import {
    BAKER_NPC_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
    type GraveSourceDefinition,
    HERBALIST_MERCHANT_ID,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { CityWorldState } from './cityWorldState'
import type { CompanionService } from './companions'
import type { CharacterController } from './controllers'
import { grantDungeonEnemyStartingStars } from './dungeonEnemyBonuses'
import type { NavigationService } from './navigation'
import { spawnNecromancer } from './necromancerSpawn'
import {
    initializeNpcIdentityProfiles,
    resolveNpcIdentitySeed,
} from './npcIdentityProfiles'
import {
    initializeNpcSpeechProfiles,
    resolveNpcSpeechSeed,
} from './npcSpeechProfiles'
import {
    type CharacterRegistrationEnvironment,
    registerRoomCharacter,
} from './roomCharacterRegistration'
import { createFriendlyGirl } from './spawns'
import { createSupportNpcs } from './supportNpcs'
import { createTrainingTargets } from './trainingTargets'
import { createEconomyWorkers } from './workerSpawns'
import {
    centerLocationId,
    type LocationState,
    type WorldLocations,
} from './worldLocations'
import { createLocationEnemies } from './worldSpawns'

export interface GraveRegistration {
    source: GraveSourceDefinition
    initialChildren: readonly string[]
    reserveRevival?: boolean
}

export function spawnRoomCharacters(
    world: WorldLocations,
    navigation: NavigationService,
    characters: Map<string, GameCharacter>,
    controllers: Map<string, CharacterController>,
    companions: CompanionService,
    npcSpeechSeed?: string,
    npcIdentitySeed?: string,
    cities?: CityWorldState,
    worldSeed?: string,
    debug = false
): GraveRegistration[] {
    const speechSeed = resolveNpcSpeechSeed(npcSpeechSeed)
    const identitySeed = resolveNpcIdentitySeed(npcIdentitySeed)
    const registration = { characters, controllers, companions }
    const graves = [...world.locations.values()].flatMap((location) =>
        spawnLocationCharacters(location, registration, worldSeed, debug)
    )
    for (const entry of [
        ...createSupportNpcs(navigation, companions, {
            cityState: (id) => cities?.snapshot(id)?.bellState,
            ...(debug
                ? {
                      debugMerchant: true,
                      onlyIds: [
                          BAKER_NPC_ID,
                          'npc_merchant_1',
                          'npc_cleric_1',
                          HERBALIST_MERCHANT_ID,
                      ],
                  }
                : {}),
        }),
        ...(debug ? [] : createEconomyWorkers(navigation)),
    ]) {
        registerRoomCharacter(entry, registration)
    }
    initializeNpcSpeechProfiles(characters.values(), speechSeed)
    initializeNpcIdentityProfiles(characters.values(), identitySeed)
    return graves
}

function spawnLocationCharacters(
    location: LocationState,
    registration: CharacterRegistrationEnvironment,
    worldSeed: string | undefined,
    debug: boolean
): GraveRegistration[] {
    const { navigation, description, dungeonPointReport } = location
    const isCenter = description.id === centerLocationId
    const debugSurface = debug && isCenter
    const enemySeed =
        debug && description.dungeonId !== DEBUG_PROCEDURAL_CAVE_ID
            ? 'debug-world'
            : (worldSeed ?? 'authored-test-world')
    const enemies = createLocationEnemies(navigation, description, enemySeed)
    if (dungeonPointReport !== undefined) {
        dungeonPointReport.unassignedBonusPoints =
            grantDungeonEnemyStartingStars(
                enemies,
                navigation,
                dungeonPointReport.bonusPoints,
                enemySeed
            )
    }
    const necromancer = spawnNecromancer(location, debugSurface)
    const graves = (navigation.grid.encounters?.graves ?? []).map((source) => ({
        source,
        initialChildren: enemies
            .filter((enemy) => enemy.graveSourceId === source.id)
            .map(({ character }) => character.id),
        ...(necromancer === undefined ? {} : { reserveRevival: true }),
    }))
    for (const entry of [
        ...(isCenter ? [createFriendlyGirl(navigation)] : []),
        ...(necromancer === undefined
            ? []
            : [necromancer, ...necromancer.skeletons]),
        ...enemies,
    ]) {
        registerRoomCharacter(entry, registration, description.id)
    }
    for (const entry of createTrainingTargets(navigation)) {
        registerRoomCharacter(
            entry,
            registration,
            entry.character.locationId,
            false
        )
    }
    return graves
}
