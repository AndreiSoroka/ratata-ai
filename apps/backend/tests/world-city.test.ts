import { npcDisplayName, type ServerMessage } from '@my-game-ratata/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadNavigationService } from '../src/game/navigation'
import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'

afterEach(() => vi.unstubAllGlobals())

describe('city and wilderness initial snapshots', () => {
    it('uses localized labels for generated actors and leaves player names to their owners', () => {
        expect(npcDisplayName('mob_skeleton_1_map-2-1', 'ru')).toBe('Скелет')
        expect(npcDisplayName('mob_slime_1_pond_map-2-1_1', 'en')).toBe('Slime')
        expect(
            npcDisplayName('mob_fat_zombie_1_dungeon-small-floor-2_1', 'en')
        ).toBe('Fat Zombie')
        expect(npcDisplayName('ash-skeleton-player_1-1', 'en')).toBe(
            'Raised Skeleton'
        )
        expect(npcDisplayName('map-2-2:training:dummy-1', 'en')).toBe(
            'Training Dummy'
        )
        expect(npcDisplayName('debug:training-dummy', 'ru')).toBe(
            'Тренировочный манекен'
        )
        expect(npcDisplayName('player_1', 'en')).toBeUndefined()
    })

    it('starts players in a peaceful city with wolves and hares in ordinary outskirts', () => {
        vi.stubGlobal('Bun', { env: {} })
        const room = new GameRoom()
        const sent: ServerMessage[] = []
        const socket = {
            send: (payload: string) =>
                sent.push(JSON.parse(payload) as ServerMessage),
        } as unknown as RoomSocket

        room.handleOpen(socket)
        room.handleMessage(
            socket,
            JSON.stringify({ nickname: 'Andrei', type: 'join' })
        )

        const init = sent.find((message) => message.type === 'world_init')
        expect(init).toBeDefined()
        if (init === undefined) {
            throw new Error('world_init was not sent')
        }

        const characters = new Map(
            init.snapshot.characters.map((character) => [
                character.id,
                character,
            ])
        )
        const player = characters.get(init.playerId)
        const girl = characters.get('npc_friendly_girl_1')
        expect(init.snapshot.location?.id).toBe('map-2-2')
        expect(
            init.snapshot.characters.some(
                (character) => character.faction === 'monsters'
            )
        ).toBe(false)
        const wilderness = room.snapshot(Date.now(), 'map-3-2').characters
        const wolf = wilderness.find((actor) => actor.archetype === 'wolf')
        expect(
            wilderness.filter((actor) => actor.archetype === 'hare')
        ).toHaveLength(4)
        expect(wilderness.some((actor) => actor.archetype === 'skeleton')).toBe(
            false
        )
        expect(wilderness.some(({ archetype }) => archetype === 'slime')).toBe(
            false
        )
        const wildernessNavigation = loadNavigationService('map-3-2')

        if (player === undefined || girl === undefined || wolf === undefined) {
            throw new Error('Missing city residents or wilderness enemies')
        }
        expect(player.faction).toBe('peaceful')
        expect(player.reputation.monsters).toBe(-100)
        expect(girl.archetype).toBe('human')
        expect(girl.controllerKind).toBe('scripted')
        expect(girl.faction).toBe('peaceful')
        expect(girl.nickname).toBe('Mira')
        expect(girl.visualId).toBe('female_player')
        expect(wolf.creatureType).toBe('beast')
        expect(wolf.faction).toBe('monsters')
        expect(wolf.health).toEqual({ kind: 'percent', percent: 100 })
        expect(room.getCharacter(wolf.id)?.maxHp).toBe(10)
        expect(wolf.resources.energy).toEqual({
            kind: 'percent',
            percent: 100,
            hasCapacity: true,
        })
        expect(room.getCharacter(wolf.id)?.config.resources.maxEnergy).toBe(160)
        expect(girl).toBeDefined()

        expect(
            room.navigation.isSolidTile(
                room.navigation.worldToTile(girl.position)
            )
        ).toBe(false)
        expect(girl.position).toEqual(
            room.navigation.grid.cityAnchors?.['service.guild']
        )
        expect(
            wildernessNavigation.isSolidTile(
                wildernessNavigation.worldToTile(wolf.position)
            )
        ).toBe(false)
    })
})
