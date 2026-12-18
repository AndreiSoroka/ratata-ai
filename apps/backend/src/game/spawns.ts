import {
    CENTER_LOCATION_ID,
    GENERATED_NPC_ID_PREFIXES,
    GENERATED_NPC_NAMES,
    getWorldLocationDefinition,
    NPC_NAMES,
    type Vector2,
} from '@my-game-ratata/contracts'

import { type GameCharacter } from './character'
import { GameCharacter as Character } from './character'
import type { GameCharacterOptions } from './characterIdentity'
import { companionSoul } from './companionProfiles'
import {
    type CharacterController,
    Mob1Controller,
    NetworkPlayerController,
} from './controllers'
import {
    createItemInstance,
    equipDirect,
    type InventoryItemInstance,
} from './inventory'
import { citySpawnPosition } from './mapCityAnchors'
import type { NavigationService, TileCoordinate } from './navigation'
import { initializeNpcProgression } from './npcProgression'

export interface SpawnedCharacter {
    character: GameCharacter
    controller: CharacterController
}

export function createSkeleton(
    navigation: NavigationService,
    idSuffix = '',
    spawnTile?: TileCoordinate,
    respawnPolicy: 'automatic' | 'none' = 'automatic',
    mortal = false,
    revivable = true,
    weapon: InventoryItemInstance | null = createItemInstance('old_sword')
): SpawnedCharacter {
    const skeleton = new Character({
        archetype: 'skeleton',
        creatureType: 'undead',
        controllerKind: 'mob1',
        mortal,
        respawnPolicy,
        revivable,
        locationId: spawnLocationId(navigation),
        faction: 'monsters',
        id: `${GENERATED_NPC_ID_PREFIXES.skeleton}${idSuffix}`,
        nickname: GENERATED_NPC_NAMES.skeleton[0],
        spawnPosition: spawnPosition(
            navigation,
            spawnTile ?? { x: 10, y: 5 },
            spawnTile ?? { x: 60, y: 36 }
        ),
    })

    if (weapon !== null) {
        equipDirect(skeleton.equipment, weapon)
    }

    return {
        character: skeleton,
        controller: new Mob1Controller(mobSeed(skeleton.id, 13_371), {
            fleeWhenThreatened: false,
        }),
    }
}

export function createSlime(
    navigation: NavigationService,
    idSuffix = '',
    spawnTile?: TileCoordinate
): SpawnedCharacter {
    return createSlimeAt(
        navigation,
        spawnPosition(
            navigation,
            { x: 11, y: 5 },
            spawnTile ?? { x: 55, y: 50 }
        ),
        idSuffix
    )
}

export function createSlimeAt(
    navigation: NavigationService,
    position: Vector2,
    idSuffix: string,
    options?: Pick<
        GameCharacterOptions,
        'dungeonSpringHome' | 'revivable' | 'mortal' | 'respawnPolicy'
    >
): SpawnedCharacter {
    const slime = new Character({
        archetype: 'slime',
        creatureType: 'ooze',
        controllerKind: 'mob1',
        locationId: spawnLocationId(navigation),
        faction: 'monsters',
        id: `${GENERATED_NPC_ID_PREFIXES.slime}${idSuffix}`,
        nickname: GENERATED_NPC_NAMES.slime[0],
        spawnPosition: position,
        ...options,
    })

    return {
        character: slime,
        controller: new Mob1Controller(mobSeed(slime.id, 41_337), {
            fleeWhenThreatened: true,
        }),
    }
}

export function mobSeed(id: string, base: number): number {
    let seed = base
    for (const char of id) {
        seed = Math.imul(seed ^ char.charCodeAt(0), 16_777_619) >>> 0
    }
    return seed
}

export function createFriendlyGirl(
    navigation: NavigationService,
    idSuffix = ''
): SpawnedCharacter {
    const girl = new Character({
        npcIdentityKey: 'mira',
        mortal: true,
        respawnPolicy: 'none',
        archetype: 'human',
        creatureType: 'humanoid',
        controllerKind: 'scripted',
        locationId: spawnLocationId(navigation),
        faction: 'peaceful',
        id: `npc_friendly_girl_1${idSuffix}`,
        nickname: NPC_NAMES.npc_friendly_girl_1[0],
        soul: companionSoul('npc_friendly_girl_1'),
        spawnPosition:
            navigation.grid.cityAnchors === undefined
                ? spawnPosition(navigation, { x: 4, y: 2 }, { x: 40, y: 28 })
                : citySpawnPosition(navigation, 'service.guild', {
                      x: 40,
                      y: 28,
                  }),
        visualId: 'female_player',
    })
    initializeNpcProgression(girl)

    return {
        character: girl,
        controller: new NetworkPlayerController(),
    }
}

export function playerSpawn(
    navigation: NavigationService,
    index: number
): Vector2 {
    const graves = Object.keys(navigation.grid.cityAnchors ?? {})
        .filter((key) => /^spawn\.grave-[0-9]+$/u.test(key))
        .sort()
    if (navigation.grid.cityAnchors !== undefined) {
        const anchor = graves[(index - 1) % graves.length]
        if (anchor === undefined) {
            throw new Error('Generated city has no grave spawn points')
        }
        const point = citySpawnPosition(navigation, anchor, { x: 1, y: 1 })
        const cemetery = navigation.grid.cityAreas?.['cemetery']
        if (
            cemetery === undefined ||
            point.x < cemetery.x ||
            point.y < cemetery.y ||
            point.x >= cemetery.x + cemetery.width ||
            point.y >= cemetery.y + cemetery.height
        ) {
            throw new Error('New identity must awaken on cemetery ground')
        }
        return point
    }
    const spawnTiles: TileCoordinate[] = [
        { x: 1, y: 1 },
        { x: 1, y: 8 },
        { x: 13, y: 8 },
        { x: 7, y: 9 },
    ]
    const tile = spawnTiles[(index - 1) % spawnTiles.length]

    const largeTiles: TileCoordinate[] = [
        { x: 42, y: 46 },
        { x: 43, y: 46 },
        { x: 41, y: 46 },
        { x: 42, y: 48 },
    ]
    return spawnPosition(
        navigation,
        tile ?? { x: 1, y: 1 },
        largeTiles[(index - 1) % largeTiles.length] ?? { x: 42, y: 46 }
    )
}

function spawnPosition(
    navigation: NavigationService,
    small: TileCoordinate,
    large: TileCoordinate
): Vector2 {
    const { width, height } = navigation.grid
    const tile = navigation.findWalkableTileNear(
        width >= 64 && height >= 64 ? large : small
    )
    if (tile === undefined) {
        throw new Error('Map has no walkable spawn tile')
    }
    return navigation.tileToWorld(tile)
}

function spawnLocationId(navigation: NavigationService): string {
    return (
        getWorldLocationDefinition(navigation.grid.id)?.id ??
        ((navigation.grid.dungeonPassages?.length ?? 0) === 0
            ? CENTER_LOCATION_ID
            : navigation.grid.id)
    )
}
