import assert from 'node:assert/strict'

import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { previewKnowledge } from '../src/ai/adminKnowledge'
import { CharacterKnowledge } from '../src/ai/characterKnowledge'
import { memoryForCharacter } from '../src/ai/characterMinds'
import {
    characterKnowledge,
    roomKnowledgeContext,
} from '../src/ai/knowledgeCatalog'
import {
    type EmbeddingProvider,
    SemanticIndex,
} from '../src/ai/localEmbeddings'
import { GameRoom } from '../src/game/room'

let room: GameRoom
beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    room = new GameRoom()
})
afterEach(() => {
    room.stop()
    vi.unstubAllGlobals()
})

function conversation() {
    const actor = room.getCharacter('npc_friendly_girl_1')
    assert(actor !== undefined)
    const memory = memoryForCharacter(actor)
    for (let at = 0; at < 128; at++) {
        memory.remember({
            id: String(at),
            at,
            text: `Беседа номер ${String(at)}`,
            senderName: 'Иван',
            senderId: 'witness',
            channel: 'whisper',
            source: 'heard',
            locationId: actor.locationId,
        })
    }
    return { actor, memory, navigation: room.navigationFor(actor) }
}

const query = 'обсуждение'

it('ranks the newest of 128 memories on the first preview and live search, even without a lexical match', async () => {
    const { actor, memory, navigation } = conversation()
    const indexed: string[] = []
    const provider: EmbeddingProvider = {
        embed: (texts, isQuery) => {
            if (isQuery !== true) {
                indexed.push(...texts)
            }
            return Promise.resolve(
                texts.map((text) =>
                    isQuery === true || text.startsWith('Беседа номер ')
                        ? [1, 0]
                        : [0, 1]
                )
            )
        },
    }
    const preview = await previewKnowledge(room, actor, query, provider)
    assert(preview !== undefined)
    expect(
        indexed.filter((text) => text.startsWith('Беседа номер '))
    ).toHaveLength(128)
    expect(preview.memories).toHaveLength(6)
    expect(preview.memories[0]).toMatchObject({
        id: '127',
        lexical: 0,
        semantic: 1,
    })
    const diagnostic = vi.fn()
    const knowledge = new CharacterKnowledge(
        provider,
        diagnostic,
        (actor, nav) =>
            characterKnowledge(actor, nav, roomKnowledgeContext(room))
    )
    try {
        const live = await knowledge.retrieve(actor, navigation, memory, query)
        expect(live.memories.map(({ id }) => id)).toEqual(
            preview.memories.map(({ id }) => id)
        )
        expect(diagnostic).not.toHaveBeenCalled()
    } finally {
        knowledge.stop()
    }
})

it('rechecks active memory after the first full queue drains', async () => {
    const { actor, memory, navigation } = conversation()
    const knowledge = new CharacterKnowledge({
        embed: (texts) => {
            memory.archivePerson('witness', 129)
            return Promise.resolve(texts.map(() => [1]))
        },
    })
    try {
        const result = await knowledge.search(actor, navigation, memory, query)
        expect(result.memories).toEqual([])
    } finally {
        knowledge.stop()
    }
})

it('stops before scheduling another batch or embedding the query', async () => {
    const { actor, memory, navigation } = conversation()
    const first = Promise.withResolvers<number[][]>()
    const started = Promise.withResolvers<undefined>()
    const embed = vi.fn(() => {
        started.resolve(undefined)
        return first.promise
    })
    const knowledge = new CharacterKnowledge({ embed })
    const pending = knowledge.search(actor, navigation, memory, query)
    await started.promise
    knowledge.stop()
    first.resolve([])
    expect(await pending).toEqual({ groups: [], entries: [], memories: [] })
    expect(embed).toHaveBeenCalledTimes(1)
})

it('keeps lexical results without retrying every queued batch after an embedding failure', async () => {
    const { actor, memory, navigation } = conversation()
    const embed = vi.fn(() => Promise.reject(new Error('unavailable')))
    const knowledge = new CharacterKnowledge({ embed })
    try {
        const result = await knowledge.search(
            actor,
            navigation,
            memory,
            'беседа'
        )
        expect(result.memories[0]?.id).toBe('127')
        expect(embed).toHaveBeenCalledTimes(1)
    } finally {
        knowledge.stop()
    }
})

it('waits again if another search refills the shared queue first', async () => {
    const diagnostic = vi.fn()
    const index = new SemanticIndex(
        {
            embed: (texts) => Promise.resolve(texts.map(() => [1])),
        },
        diagnostic
    )
    try {
        const results = await Promise.all(
            ['a', 'b', 'c'].map((prefix) =>
                index.rankPassages(
                    query,
                    Array.from({ length: 256 }, (_, i) => ({
                        key: prefix + String(i),
                        text: prefix,
                    }))
                )
            )
        )
        expect(results.map((scores) => scores.size)).toEqual([256, 256, 256])
        expect(diagnostic).not.toHaveBeenCalled()
    } finally {
        index.stop()
    }
})
