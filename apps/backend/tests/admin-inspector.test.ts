import assert from 'node:assert/strict'

import type { AdminNpcRoster } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { adminKnowledge, previewKnowledge } from '../src/ai/adminKnowledge'
import { CharacterKnowledge } from '../src/ai/characterKnowledge'
import {
    memoryForCharacter,
    peekMemoryForCharacter,
} from '../src/ai/characterMinds'
import {
    characterKnowledge,
    roomKnowledgeContext,
} from '../src/ai/knowledgeCatalog'
import type { EmbeddingProvider } from '../src/ai/localEmbeddings'
import { readCachedConstellationLayout } from '../src/game/personalConstellationSky'
import { GameRoom } from '../src/game/room'
import { createNpcAiSettingsHandler } from '../src/npcAiSettingsServer'

const miraId = 'npc_friendly_girl_1'
const origin = 'http://127.0.0.1:7134'
const host = '127.0.0.1:7132'
const binding = { port: 7132, shared: true, uiPort: 7134 }
const worldMode = {
    readMode: () => 'online_ai' as const,
    writeMode: () => undefined,
}
const unavailable: EmbeddingProvider = {
    embed: () => Promise.reject(new Error('unavailable')),
}
const available: EmbeddingProvider = {
    embed: (texts, isQuery) =>
        Promise.resolve(
            texts.map(() => (isQuery === true ? [1, 0] : [0.1, 0.9]))
        ),
}
let room: GameRoom
beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    room = new GameRoom()
})
afterEach(() => {
    room.stop()
    vi.unstubAllGlobals()
})

function getActor(id: string) {
    const actor = room.getCharacter(id)
    assert(actor !== undefined)
    return actor
}

function request(
    path: string,
    method = 'GET',
    data?: unknown,
    headers: Record<string, string> = {}
) {
    return new Request(`http://${host}/api/debug/${path}`, {
        method,
        headers: {
            host,
            origin,
            'sec-fetch-site': 'same-site',
            ...headers,
            ...(data === undefined
                ? {}
                : { 'content-type': 'application/json' }),
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    })
}

it('requires a direct loopback socket, matching Host and exact admin origin for reads and writes', async () => {
    const roomAccess = vi.fn(() => room)
    const handle = createNpcAiSettingsHandler(
        { worldMode, room: roomAccess },
        binding
    )
    const cases: Array<[string | undefined, Record<string, string>]> = [
        [undefined, {}],
        ['192.168.2.3', {}],
        ['127.0.0.1', { origin: 'http://127.0.0.1:4173' }],
        ['127.0.0.1', { origin: 'null' }],
        ['127.0.0.1', { host: 'localhost:7132' }],
        ['127.0.0.1', { host: 'admin.evil.test:7132' }],
        ['127.0.0.1', { 'x-forwarded-for': '127.0.0.1' }],
        ['127.0.0.1', { forwarded: 'for=127.0.0.1' }],
        ['127.0.0.1', { 'sec-fetch-site': 'cross-site' }],
    ]
    for (const [peer, headers] of cases) {
        for (const method of ['GET', 'PUT', 'OPTIONS', 'DELETE']) {
            const response = await handle(
                request('recording', method, undefined, headers),
                peer
            )
            expect(response.status).toBe(403)
            expect(response.headers.has('access-control-allow-origin')).toBe(
                false
            )
        }
    }
    const noOrigin = request('npcs')
    noOrigin.headers.delete('origin')
    expect((await handle(noOrigin, '127.0.0.1')).status).toBe(403)
    expect(roomAccess).not.toHaveBeenCalled()
    const preflight = await handle(
        request('recording', 'OPTIONS'),
        '::ffff:127.0.0.1'
    )
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin)
    expect(preflight.headers.get('access-control-allow-methods')).toContain(
        'PUT'
    )
    expect(roomAccess).not.toHaveBeenCalled()
})

it('reports startup, reads the real room and toggles recording without a provider selection control', async () => {
    let active: GameRoom | undefined = undefined
    const api = createNpcAiSettingsHandler(
        { worldMode, room: () => active },
        binding
    )
    const call = (path: string, method = 'GET', data?: unknown) =>
        api(request(path, method, data), '127.0.0.1')
    const unavailable = await call('npcs')
    expect(unavailable.status).toBe(503)
    expect(await unavailable.json()).toEqual({
        code: 'world_not_ready',
        error: 'Мир ещё не запущен.',
    })
    active = room
    const index = await call('npcs')
    expect(index.headers.get('access-control-allow-origin')).toBe(origin)
    expect(index.headers.get('cache-control')).toBe('no-store')
    const { actors } = (await index.json()) as AdminNpcRoster
    expect(actors.some(({ id }) => id === miraId)).toBe(true)
    for (const path of ['npcs', 'prompts', 'memory', 'knowledge', 'turns']) {
        expect((await call(path + '?actorId=missing')).status).toBe(404)
        expect((await call(path + '?actorId=' + miraId)).status).toBe(200)
    }
    expect((await call('relationships')).status).toBe(200)
    expect(
        (await call('relationships?fromId=' + miraId + '&toId=npc_cleric_1'))
            .status
    ).toBe(200)
    expect(await (await call('recording')).json()).toMatchObject({
        recording: false,
        count: 0,
    })
    const invalidRecording = await call('recording', 'PUT', { recording: 'on' })
    expect(invalidRecording.status).toBe(400)
    expect(await invalidRecording.json()).toEqual({
        code: 'invalid_recording',
        error: 'Неверный режим записи.',
    })
    expect(
        (await call('recording', 'PUT', { recording: true, actorId: miraId }))
            .status
    ).toBe(400)
    for (const recording of [true, false]) {
        expect(
            await (await call('recording', 'PUT', { recording })).json()
        ).toMatchObject({ recording })
    }
    expect(await (await call('turns', 'DELETE')).json()).toMatchObject({
        count: 0,
        bytes: 0,
    })
    expect(
        (
            await call('search', 'POST', {
                actorId: miraId,
                query: 'а'.repeat(301),
            })
        ).status
    ).toBe(400)
    expect(
        (await call('search', 'POST', { actorId: 'missing', query: 'мастер' }))
            .status
    ).toBe(404)
    const lookup = await call('search', 'POST', {
        actorId: miraId,
        query: 'Игнат',
    })
    expect(await lookup.json()).toMatchObject({
        mode: 'lexical',
        query: 'Игнат',
    })
})

it('does not create memory, remember city locations or generate a personal sky when inspecting', async () => {
    const mira = getActor(miraId)
    const before = peekMemoryForCharacter(mira)
    const sky = readCachedConstellationLayout(mira)
    const snapshot = vi.spyOn(room, 'snapshot')
    const knowledge = adminKnowledge(room, mira)
    expect(
        knowledge.entries.some(({ id }) => id === 'service-home:npc_cleric_1')
    ).toBe(true)
    expect(
        knowledge.entries.some(({ group }) => group === 'prayer.doctrine')
    ).toBe(false)
    expect(JSON.stringify(knowledge)).not.toContain(
        'character:npc_magic_slime_1'
    )
    await previewKnowledge(room, mira, 'Игнат', unavailable)
    expect(snapshot).not.toHaveBeenCalled()
    expect(peekMemoryForCharacter(mira)).toBe(before)
    expect(readCachedConstellationLayout(mira)).toBe(sky)
    mira.locationId = 'map-2-1'
    expect(
        adminKnowledge(room, mira).entries.some(
            ({ id }) => id === 'service-home:npc_cleric_1'
        )
    ).toBe(false)
})

it.each([
    ['lexical', unavailable],
    ['hybrid', available],
] as const)(
    'reproduces the %s search with scores and no subscriptions or chat changes',
    async (mode, provider) => {
        const mira = getActor(miraId)
        const memory = memoryForCharacter(mira)
        memory.remember({
            id: 'heard',
            senderId: 'known',
            senderName: 'Свидетель',
            text: 'Игнат чинит мои вещи',
            channel: 'whisper',
            source: 'heard',
            at: 12,
            locationId: mira.locationId,
        })
        const other = memoryForCharacter(getActor('npc_cleric_1'))
        const first = memory.entries()[0]
        assert(first !== undefined)
        other.remember({
            ...first,
            id: 'foreign',
            text: 'Игнат слышал чужой шёпот',
        })
        const messages = structuredClone(memory.entries())
        const subscribe = vi.spyOn(memory, 'subscribe')
        const query = 'Что умеет делать кузнец Игнат?'
        const preview = await previewKnowledge(room, mira, query, provider)
        assert(preview !== undefined)
        expect(preview.mode).toBe(mode)
        expect(subscribe).not.toHaveBeenCalled()
        expect(memory.entries()).toEqual(messages)
        expect(preview.memories.map(({ id }) => id)).toEqual(['heard'])
        expect(preview.entries.length).toBeGreaterThan(0)
        const search = new CharacterKnowledge(
            provider,
            () => undefined,
            (actor, nav) =>
                characterKnowledge(actor, nav, roomKnowledgeContext(room))
        )
        try {
            const actual = await search.retrieve(
                mira,
                room.navigationFor(mira),
                memory,
                query
            )
            expect(
                preview.entries.map(({ id, text }) => ({ id, text }))
            ).toEqual(actual.entries.map(({ id, text }) => ({ id, text })))
            expect(preview.memories.map(({ id }) => id)).toEqual(
                actual.memories.map(({ id }) => id)
            )
            for (const item of [...preview.entries, ...preview.memories]) {
                expect(item.score).toBeCloseTo(
                    item.lexical + (item.semantic ?? 0)
                )
            }
        } finally {
            search.stop()
        }
    }
)

it('discards stale preview results if an interlocutor retires during ranking', async () => {
    const mira = getActor(miraId)
    const memory = memoryForCharacter(mira)
    memory.remember({
        id: 'secret',
        senderId: 'old',
        senderName: 'Борис',
        text: 'Запомни меня',
        channel: 'whisper',
        source: 'heard',
        at: 14,
        locationId: mira.locationId,
    })
    const result = await previewKnowledge(room, mira, 'Запомни', {
        embed: (texts) => {
            memory.archivePerson('old', 15)
            return Promise.resolve(texts.map(() => [1]))
        },
    })
    expect(result).toBeUndefined()
})
