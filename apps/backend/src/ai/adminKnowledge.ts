import type {
    AdminKnowledge,
    AdminSearchResult,
    AdminSearchScore,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import { CharacterKnowledge, type KnowledgeScoring } from './characterKnowledge'
import { peekMemoryForCharacter } from './characterMinds'
import {
    characterKnowledge,
    landmarkText,
    roomKnowledgeContext,
} from './knowledgeCatalog'
import { characterKnowledgeScope } from './knowledgeScope'
import { type EmbeddingProvider, LocalEmbeddings } from './localEmbeddings'

function catalog(room: GameRoom) {
    return (actor: GameCharacter) =>
        characterKnowledge(actor, room.navigationFor(actor), {
            ...roomKnowledgeContext(room),
            readOnly: true,
        })
}

export function adminKnowledge(
    room: GameRoom,
    actor: GameCharacter
): AdminKnowledge {
    const { topics, expertise } = characterKnowledgeScope(actor)
    const navigation = room.navigationFor(actor)
    const entries = catalog(room)(actor)
    const visible = new Set(entries.map(({ id }) => id))
    return {
        topics,
        expertise,
        entries: entries.map(({ extends: parent, ...entry }) => ({
            ...entry,
            ...(parent !== undefined && visible.has(parent)
                ? { extends: parent }
                : {}),
            text: landmarkText(entry, actor, navigation),
        })),
    }
}

function score(
    lexical: number,
    semantic: number | undefined
): AdminSearchScore {
    return {
        lexical,
        semantic: semantic ?? null,
        score: lexical + (semantic ?? 0),
    }
}

/** A private, disposable index. There is no subscription, provider session or persistent cache. */
export async function previewKnowledge(
    room: GameRoom,
    actor: GameCharacter,
    query: string,
    provider: EmbeddingProvider = new LocalEmbeddings(() => undefined),
    signal?: AbortSignal
): Promise<AdminSearchResult | undefined> {
    const knowledge = new CharacterKnowledge(
        { embed: (texts, isQuery) => provider.embed(texts, isQuery) },
        () => undefined,
        catalog(room)
    )
    const mind = peekMemoryForCharacter(actor)
    const stillCurrent = checkIdentity(room, actor)
    const memory = mind ?? { conversationId: '', activeEntries: () => [] }
    const scoring: KnowledgeScoring = {
        articles: new Map(),
        memories: new Map(),
        semantic: new Map(),
    }
    function stop() {
        knowledge.stop()
        provider.stop?.()
    }
    if (aborted(signal)) {
        stop()
        return undefined
    }
    signal?.addEventListener('abort', stop, { once: true })
    try {
        const result = await knowledge.search(
            actor,
            room.navigationFor(actor),
            memory,
            query,
            scoring
        )
        if (aborted(signal) || !stillCurrent()) {
            return undefined
        }
        return {
            query,
            mode: scoring.semantic.size > 0 ? 'hybrid' : 'lexical',
            entries: result.entries.map((entry) => ({
                ...entry,
                ...score(
                    scoring.articles.get(entry.id) ?? 0,
                    scoring.semantic.get(entry.id)
                ),
            })),
            memories: result.memories.map((entry) => ({
                ...entry,
                ...score(
                    scoring.memories.get(entry.id) ?? 0,
                    scoring.semantic.get(
                        `memory:${memory.conversationId}:${entry.id}`
                    )
                ),
            })),
        }
    } finally {
        signal?.removeEventListener('abort', stop)
        if (!aborted(signal)) {
            stop()
        }
    }
}

function checkIdentity(room: GameRoom, actor: GameCharacter) {
    const mind = peekMemoryForCharacter(actor)
    const revision = mind?.retirementRevision
    const location = actor.locationId
    return () =>
        room.getCharacter(actor.id) === actor &&
        actor.locationId === location &&
        peekMemoryForCharacter(actor) === mind &&
        mind?.retirementRevision === revision
}

function aborted(signal?: AbortSignal) {
    return signal?.aborted === true
}
