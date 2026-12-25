import { randomUUID } from 'node:crypto'

import type { HeroClass } from '@my-game-ratata/contracts'

import { GameCharacter } from './character'
import { initializeFatZombieConstellation } from './fatZombieConstellation'
import { createItemInstance, equipDirect } from './inventory'
import type { NavigationService } from './navigation'
import { playerSpawn } from './spawns'

interface PlayerOptions {
    nickname: string
    nicknameKey: string
    archetype: GameCharacter['archetype']
    heroClass: HeroClass | undefined
    spawnedAt?: number
}

export function createRoomPlayerFactory(
    characters: Map<string, GameCharacter>,
    nicknames: Map<string, string>,
    navigation: () => NavigationService,
    configure: (actor: GameCharacter) => void,
    now = Date.now
) {
    let index = 0
    return (
        nickname: string,
        nicknameKey: string,
        archetype: GameCharacter['archetype'],
        heroClass: HeroClass | undefined
    ): GameCharacter => {
        const character = createRoomPlayer(
            characters,
            nicknames,
            navigation(),
            ++index,
            { nickname, nicknameKey, archetype, heroClass, spawnedAt: now() }
        )
        configure(character)
        return character
    }
}

export function createRoomPlayer(
    characters: Map<string, GameCharacter>,
    nicknames: Map<string, string>,
    navigation: NavigationService,
    index: number,
    options: PlayerOptions
): GameCharacter {
    const character = new GameCharacter({
        id: `player_${String(index)}`,
        spawnPosition: playerSpawn(navigation, index),
        archetype: options.archetype,
        controllerKind: 'network_player',
        ...(options.archetype === 'human' && options.heroClass !== undefined
            ? { heroClass: options.heroClass }
            : {}),
        nickname: options.nickname,
        ...(options.spawnedAt === undefined
            ? {}
            : { spawnedAt: options.spawnedAt }),
    })
    if (character.heroClass === 'ranger' && character.archetype === 'human') {
        equipDirect(character.equipment, createItemInstance('slingshot'))
    }
    if (character.archetype === 'skeleton') {
        equipDirect(character.equipment, createItemInstance('old_sword'))
    }
    if (character.archetype === 'fat_zombie') {
        initializeFatZombieConstellation(character, randomUUID())
    }
    characters.set(character.id, character)
    nicknames.set(options.nicknameKey, character.id)
    return character
}
