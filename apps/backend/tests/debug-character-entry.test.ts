import assert from 'node:assert/strict'

import {
    archetypeCreatureTypes,
    CENTER_LOCATION_ID,
    type JoinClientMessage,
    playableArchetypes,
    type ServerMessage,
    type WorldInitServerMessage,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { parseClientMessage } from '../src/game/messages'
import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'
import { WorldMaps } from '../src/game/worldMaps'
import { createFetchHandler } from '../src/server'

afterEach(() => vi.unstubAllGlobals())

it('allows only playable archetypes at entry', () => {
    for (const archetype of playableArchetypes) {
        const command = { type: 'join', nickname: 'Tester', archetype }
        expect(parseClientMessage(JSON.stringify(command))).toEqual({
            message: command,
        })
    }
    for (const archetype of ['wolf', 'hare', 'dragon']) {
        expect(
            parseClientMessage(
                JSON.stringify({
                    type: 'join',
                    nickname: 'Tester',
                    archetype,
                })
            )
        ).toEqual({ error: 'Unknown character archetype' })
    }
})

it('gates debug characters on the server without detaching an active human', async () => {
    vi.stubGlobal('Bun', { env: {} })
    const room = new GameRoom()
    try {
        await expect(readiness(room)).resolves.toEqual({ state: 'ready' })
        const client = socket(room)
        const joined = client.join({ nickname: 'Safe human' })
        assert(joined !== undefined)
        const actor = room.getCharacter(joined.playerId)
        assert(actor !== undefined)
        for (const archetype of playableArchetypes) {
            if (archetype === 'human') {
                continue
            }
            expect(
                client.join({ nickname: archetype, archetype })
            ).toBeUndefined()
            expect(client.sent.at(-1)).toMatchObject({
                type: 'error',
                code: 'debug_character_unavailable',
            })
            expect(actor.connected).toBe(true)
        }
        expect(client.join({ nickname: 'Another human' })?.playerId).toBe(
            'player_2'
        )
    } finally {
        room.stop()
    }
})

it('joins the Proving Grounds with species rules and resumes the same living character', async () => {
    vi.stubGlobal('Bun', { env: {} })
    const maps = new WorldMaps({ profile: 'debug', seed: 'character-entry' })
    const room = new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
    })
    try {
        await expect(readiness(room)).resolves.toEqual({
            state: 'ready',
            debugCharacterSelection: true,
        })
        for (const archetype of playableArchetypes) {
            const client = socket(room)
            const nickname = `Test ${archetype}`
            const joined = client.join({
                nickname,
                archetype,
                heroClass: 'arcanist',
                requestResumeToken: true,
            })
            assert(joined?.resumeToken !== undefined)
            const actor = room.getCharacter(joined.playerId)
            assert(actor !== undefined)
            expect(actor).toMatchObject({
                archetype,
                creatureType: archetypeCreatureTypes[archetype],
                controllerKind: 'network_player',
                connected: true,
                mortal: true,
                faction: 'peaceful',
                locationId: CENTER_LOCATION_ID,
            })
            expect(actor.heroClass).toBe(
                archetype === 'human' ? 'arcanist' : undefined
            )
            expect(actor.abilities.known.has('spark')).toBe(
                archetype === 'human'
            )
            if (archetype === 'skeleton') {
                expect(actor.equipment.weapon?.itemId).toBe('old_sword')
                expect(actor.abilities.known.has('skeleton_strike')).toBe(true)
            }
            if (archetype === 'fat_zombie') {
                expect([...actor.progression.constellations.opened]).toEqual([
                    'fat_zombie.root',
                ])
            }

            room.handleClose(client.connection)
            if (archetype === 'slime') {
                const mismatch = socket(room)
                expect(
                    mismatch.join({
                        nickname,
                        archetype: 'skeleton',
                        resumeToken: joined.resumeToken,
                    })
                ).toBeUndefined()
                expect(mismatch.sent.at(-1)).toMatchObject({
                    type: 'error',
                    code: 'archetype_mismatch',
                    textMessage: { key: 'authored.error.archetypeMismatch' },
                })
                expect(actor.connected).toBe(false)
            }
            const next = socket(room).join({
                nickname,
                resumeToken: joined.resumeToken,
            })
            expect(next?.playerId).toBe(actor.id)
            expect(room.getCharacter(actor.id)).toBe(actor)
            expect(actor.archetype).toBe(archetype)
        }
    } finally {
        room.stop()
    }
})

async function readiness(room: GameRoom): Promise<unknown> {
    const response = await createFetchHandler(room)(
        new Request('http://localhost/ready')
    )
    assert(response !== undefined)
    return response.json()
}

function socket(room: GameRoom) {
    const sent: ServerMessage[] = []
    const connection = {
        send: (raw: string) => sent.push(JSON.parse(raw) as ServerMessage),
    } as unknown as RoomSocket
    room.handleOpen(connection)
    return {
        connection,
        sent,
        join(options: Omit<JoinClientMessage, 'type'>) {
            const before = sent.length
            room.handleMessage(
                connection,
                JSON.stringify({ type: 'join', ...options })
            )
            return sent
                .slice(before)
                .find(
                    (message): message is WorldInitServerMessage =>
                        message.type === 'world_init'
                )
        },
    }
}
