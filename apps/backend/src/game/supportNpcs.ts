import {
    BAKER_NPC_ID,
    CENTER_LOCATION_ID,
    type CharacterArchetype,
    type CharacterVisualId,
    type CityBellState,
    type CreatureType,
    DEBUG_MERCHANT_ID,
    HERBALIST_MERCHANT_ID,
    type HeroClass,
    NPC_NAMES,
    type PrayerAbilityId,
    type Vector2,
} from '@my-game-ratata/contracts'

import { ArtisanController } from './artisanController'
import { GameCharacter } from './character'
import { artisanRecipes } from './cityEconomy'
import { cityResidents } from './cityResidents'
import { ClericController } from './clericController'
import { CompanionController } from './companionControllers'
import { companionProfiles, companionSoul } from './companionProfiles'
import type { CompanionService } from './companions'
import { NetworkPlayerController } from './controllers'
import { gateGuardIds, gateGuards } from './gateGuards'
import { addInventoryItems, createItemInstance, equipDirect } from './inventory'
import { citySpawnPosition } from './mapCityAnchors'
import type { NavigationService, TileCoordinate } from './navigation'
import type { NpcIdentityKey } from './npcIdentityCatalog'
import { initializeNpcProgression } from './npcProgression'
import type { SpawnedCharacter } from './spawns'

interface SupportDefinition {
    anchorId?: string
    preferredAnchorId?: string
    spawnOffset?: Vector2
    requiresCityState?: { locationId: string; state: CityBellState }
    knownPrayers?: readonly PrayerAbilityId[]
    npcIdentityKey?: NpcIdentityKey
    archetype?: CharacterArchetype
    heroClass?: HeroClass
    id: string
    nickname: string
    tile: TileCoordinate
    creatureType: CreatureType
    visualId: CharacterVisualId
}

const veteranArrowSupply = 30
const definitions: SupportDefinition[] = [
    ...cityResidents,
    {
        creatureType: 'humanoid',
        id: 'npc_merchant_1',
        anchorId: 'service.shop',
        nickname: NPC_NAMES.npc_merchant_1[0],
        visualId: 'male_mage',
        tile: { x: 40, y: 60 },
    },
    {
        creatureType: 'humanoid',
        id: 'npc_cleric_1',
        anchorId: 'service.chapel',
        preferredAnchorId: 'resident.vera',
        npcIdentityKey: 'vera',
        nickname: NPC_NAMES.npc_cleric_1[0],
        heroClass: 'cleric',
        knownPrayers: ['pray', 'pray_road'],
        visualId: 'female_mage',
        tile: { x: 55, y: 27 },
    },
    {
        creatureType: 'humanoid',
        id: 'npc_scholar_1',
        anchorId: 'service.library',
        nickname: NPC_NAMES.npc_scholar_1[0],
        visualId: 'male_mage',
        tile: { x: 66, y: 33 },
    },
    {
        creatureType: 'humanoid',
        id: 'npc_princess_1',
        anchorId: 'service.inn.princess',
        nickname: NPC_NAMES.npc_princess_1[0],
        visualId: 'female_player',
        tile: { x: 27, y: 50 },
    },
    {
        creatureType: 'humanoid',
        id: 'npc_veteran_1',
        anchorId: 'service.inn',
        spawnOffset: { x: 16, y: 0 },
        nickname: NPC_NAMES.npc_veteran_1[0],
        visualId: 'male_player_2',
        tile: { x: 30, y: 50 },
    },
    ...gateGuards.map(({ id, direction, tile }): SupportDefinition => ({
        creatureType: 'humanoid',
        id,
        anchorId: `guard.${direction}`,
        nickname: NPC_NAMES[id][0],
        heroClass: 'ranger',
        visualId: 'female_player',
        tile,
    })),
    {
        creatureType: 'ooze',
        id: 'npc_magic_slime_1',
        anchorId: 'service.chapel',
        spawnOffset: { x: -16, y: 16 },
        requiresCityState: { locationId: CENTER_LOCATION_ID, state: 'active' },
        npcIdentityKey: 'kaplya',
        nickname: NPC_NAMES.npc_magic_slime_1[0],
        archetype: 'slime',
        visualId: 'slime',
        tile: { x: 22, y: 62 },
    },
]

export const debugSupportIds = [
    BAKER_NPC_ID,
    'npc_merchant_1',
    'npc_cleric_1',
    HERBALIST_MERCHANT_ID,
]

const debugMerchantAnchor = 'service.debug-merchant'
const debugMerchant: SupportDefinition = {
    creatureType: 'humanoid',
    id: DEBUG_MERCHANT_ID,
    anchorId: debugMerchantAnchor,
    nickname: NPC_NAMES[DEBUG_MERCHANT_ID][0],
    visualId: 'male_player_2',
    tile: { x: 11, y: 6 },
}

export function createSupportNpcs(
    navigation: NavigationService,
    companions: CompanionService,
    options: SupportSpawnOptions = {}
): SpawnedCharacter[] {
    return eligibleDefinitions(options).map((definition) => {
        const profile = companionProfiles[definition.id]
        const character = new GameCharacter({
            npcIdentityKey: definition.npcIdentityKey,
            archetype: definition.archetype ?? 'human',
            creatureType: definition.creatureType,
            controllerKind: 'scripted',
            faction: 'peaceful',
            ...(definition.heroClass === undefined
                ? {}
                : { heroClass: definition.heroClass }),
            id: definition.id,
            mortal: true,
            respawnPolicy: 'none',
            nickname: definition.nickname,
            ...(options.spawnedAt === undefined
                ? {}
                : { spawnedAt: options.spawnedAt }),
            soul: companionSoul(definition.id),
            spawnPosition: supportSpawnPosition(navigation, definition),
            visualId: definition.visualId,
        })
        if (gateGuardIds.has(definition.id)) {
            character.tags.add('guard')
        }
        if (definition.id === 'npc_cleric_1') {
            character.tags.add('cleric')
        }
        for (const prayer of definition.knownPrayers ?? []) {
            character.abilities.known.add(prayer)
        }
        initializeNpcProgression(character)
        if (definition.id === 'npc_scholar_1') {
            character.tags.add('scholar')
        }
        if (definition.id === 'npc_veteran_1') {
            equipDirect(character.equipment, createItemInstance('old_sword'))
            addInventoryItems(character.inventory, [
                createItemInstance('simple_bow'),
                createItemInstance('wooden_arrow', veteranArrowSupply),
            ])
        }
        if (profile !== undefined) {
            character.soul.companion = {
                canFight: profile.canFight,
                lastReply: null,
                leaderId: null,
                order: 'idle',
            }
        }
        return {
            character,
            controller: supportController(
                definition,
                companions,
                profile !== undefined
            ),
        }
    })
}

function supportController(
    definition: SupportDefinition,
    companions: CompanionService,
    hasProfile: boolean
): SpawnedCharacter['controller'] {
    if (artisanRecipes(definition.id).length > 0) {
        return new ArtisanController()
    }
    if (definition.heroClass === 'cleric') {
        return new ClericController()
    }
    return hasProfile
        ? new CompanionController(companions)
        : new NetworkPlayerController()
}

interface SupportSpawnOptions {
    onlyIds?: readonly string[]
    debugMerchant?: boolean
    spawnedAt?: number
    cityState?: (locationId: string) => CityBellState | undefined
}
function eligibleDefinitions(
    options: SupportSpawnOptions
): SupportDefinition[] {
    const eligible = definitions.filter((definition) => {
        if (
            options.onlyIds !== undefined &&
            !options.onlyIds.includes(definition.id)
        ) {
            return false
        }
        const required = definition.requiresCityState
        const actual =
            required === undefined
                ? undefined
                : options.cityState?.(required.locationId)
        return actual === undefined || actual === required?.state
    })
    return options.debugMerchant === true
        ? [...eligible, debugMerchant]
        : eligible
}

/** Authored public service homes, not live actor positions. */
export function supportNpcHomeDefinitions(navigation?: NavigationService) {
    const homes =
        navigation?.grid.cityAnchors?.[debugMerchantAnchor] === undefined
            ? definitions
            : [
                  ...definitions.filter(
                      ({ id, requiresCityState }) =>
                          debugSupportIds.includes(id) ||
                          requiresCityState !== undefined
                  ),
                  debugMerchant,
              ]
    return homes.map((definition) => {
        const { id, nickname, tile, requiresCityState } = definition
        return {
            id,
            name: nickname,
            tile: { ...tile },
            ...(requiresCityState === undefined
                ? {}
                : { requiresCityState: { ...requiresCityState } }),
            ...(navigation === undefined
                ? {}
                : {
                      position: supportSpawnPosition(navigation, definition),
                  }),
        }
    })
}

function supportSpawnPosition(
    navigation: NavigationService,
    { anchorId, preferredAnchorId, id, tile, spawnOffset }: SupportDefinition
): Vector2 {
    const anchor =
        preferredAnchorId !== undefined &&
        navigation.grid.cityAnchors?.[preferredAnchorId] !== undefined
            ? preferredAnchorId
            : (anchorId ?? `resident.${id}`)
    return citySpawnPosition(navigation, anchor, tile, spawnOffset)
}
