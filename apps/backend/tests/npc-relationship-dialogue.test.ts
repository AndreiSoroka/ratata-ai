import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { adminPair } from '../src/ai/adminRelationships'
import { parseNpcAiConfig } from '../src/ai/config'
import type { NpcAiReply } from '../src/ai/types'
import type { GameCharacter } from '../src/game/character'
import { recordContextualRelationship } from '../src/game/contextualNpcRelationships'
import { GameRoom } from '../src/game/room'
import { controlledNpcProvider, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const leiaId = 'npc_princess_1'
const branId = 'npc_veteran_1'
const neutral = { liking: 0, trust: 0, respect: 0, grudge: 0 }
const insulted = { liking: -2, trust: 0, respect: -1, grudge: 3 }

let room: GameRoom
let provider: ReturnType<typeof controlledNpcProvider>
let leia: GameCharacter
let bran: GameCharacter
let player: ReturnType<typeof joinScenarioRoom>

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    provider = controlledNpcProvider()
    room = new GameRoom(undefined, {
        ai: {
            provider,
            config: parseNpcAiConfig(
                {
                    proactive: false,
                    npcs: [
                        { actorId: leiaId, role: 'companion' },
                        { actorId: branId, role: 'companion' },
                    ],
                },
                true
            ),
        },
    })
    room.start()
    player = joinScenarioRoom(room, 'Saela')
    const princess = room.getCharacter(leiaId)
    const veteran = room.getCharacter(branId)
    if (princess === undefined || veteran === undefined) {
        throw new Error('Missing relationship fixture NPC')
    }
    leia = princess
    bran = veteran
    for (const actor of [player.actor, bran]) {
        actor.locationId = leia.locationId
        actor.position = { ...leia.position }
    }
})

afterEach(() => {
    room.stop()
    vi.useRealTimers()
})

async function send(
    text: string,
    relationshipSignal: NonNullable<NpcAiReply['relationshipSignal']> | null,
    addressed = true,
    speech: string | null = 'Я услышала тебя.'
) {
    vi.setSystemTime(Date.now() + 10_000)
    const index = provider.turns.length
    player.send({
        type: 'chat',
        text,
        ...(addressed ? { targetId: leia.id } : {}),
    })
    await vi.advanceTimersByTimeAsync(150)
    const turn = provider.turns[index]
    if (turn === undefined) {
        throw new Error(`Missing response turn for ${text}`)
    }
    turn.resolve(npcReply(null, { speech, relationshipSignal }))
    await vi.advanceTimersByTimeAsync(150)
    return turn.context
}

function relation(npc = leia) {
    return room.social.society.history.relationship(npc.id, player.actor.id)
}

it('applies one private insult from the addressed Leia conversation and ignores a replay', async () => {
    await send('внешность так себе', null)
    await send('да к тебе', null)
    const context = await send('что внешность так себе', 'insult')
    const incoming = context.events[0]
    if (incoming?.kind !== 'message') {
        throw new Error('Missing addressed utterance')
    }
    expect(context.relationshipUtteranceId).toBe(incoming.id)
    await send('ты страшная', 'insult')
    await send(
        'говорю по делу, ты страшная, мне не нравится, уродство',
        'insult'
    )

    vi.setSystemTime(Date.now() + 30_000)
    recordContextualRelationship(room, leia, incoming, 'insult')
    expect(relation()).toEqual(insulted)
    expect(relation(bran)).toEqual(neutral)
    expect(provider.turns.map(({ context }) => context.actorId)).toEqual(
        Array(5).fill(leia.id)
    )
    expect(
        adminPair(room, leia.id, player.actor.id)?.forward.incidents
    ).toMatchObject([
        {
            kind: 'contextual_insult',
            actorId: player.actor.id,
            targetId: leia.id,
        },
    ])
    expect(
        room.social.society.history.knownIncidents(
            bran.id,
            undefined,
            player.actor.id
        )
    ).toEqual([])
    expect(
        room.social.society.history.communityReputation(
            leia.locationId,
            player.actor.id
        )
    ).toEqual({ honesty: 0, usefulness: 0, danger: 0 })
})

it('ignores a model label for either listener in unaddressed chat and for a quoted insult', async () => {
    const broadcast = await send('ты страшная', 'insult', false)
    expect(broadcast.relationshipUtteranceId).toBeUndefined()
    const other = provider.turns[1]
    expect(new Set([broadcast.actorId, other?.context.actorId])).toEqual(
        new Set([leia.id, bran.id])
    )
    expect(other?.context.relationshipUtteranceId).toBeUndefined()
    other?.resolve(
        npcReply(null, { speech: 'Ты кому это?', relationshipSignal: 'insult' })
    )
    await vi.advanceTimersByTimeAsync(150)
    const quoted = await send('Он сказал «ты страшная».', 'insult')
    expect(quoted.relationshipUtteranceId).toBeUndefined()
    expect(relation()).toEqual(neutral)
    expect(relation(bran)).toEqual(neutral)
})

it('caps thanks and pardons only one recent incident per pair', async () => {
    await send('Прости меня.', 'apology')
    expect(relation()).toEqual(neutral)
    await send('ты страшная', 'insult')
    await send('Прости за грубость.', 'apology')
    await send('Ещё раз извини за грубость.', 'apology')
    await send('Спасибо, что выслушала.', 'praise')
    await send('Я очень благодарна тебе.', 'praise')
    expect(relation()).toEqual({ ...insulted, grudge: 2, liking: -1 })
    vi.setSystemTime(Date.now() + 120_000)
    await send('Спасибо за терпение.', 'praise')
    await send('Прости за то оскорбление.', 'apology')
    expect(relation()).toMatchObject({ liking: 0, respect: -1 })
    expect(
        room.social.society.history
            .knownIncidents(leia.id)
            .map(({ kind }) => kind)
    ).toEqual(['praise', 'praise', 'apology', 'contextual_insult'])
})

it('records a live addressed insult even if Leia stays silent', async () => {
    const context = await send('Ты страшная.', 'insult', true, null)
    expect(context.relationshipUtteranceId).toBeDefined()
    expect(provider.turns).toHaveLength(1)
    expect(relation()).toEqual(insulted)
})

it('shares the insult cooldown with deterministic reactions without publicizing the private incident', () => {
    const first = {
        kind: 'message',
        channel: 'say',
        nearby: 'addressed',
        conversationId: 'live-turn',
        id: 'first',
        senderId: player.actor.id,
        locationId: leia.locationId,
        position: { ...player.actor.position },
        at: room.gameplayNow(),
        text: 'Ты страшная.',
    } as const
    const society = room.social.society
    recordContextualRelationship(room, leia, first, 'insult')
    society.observeDialogue(leia, {
        ...first,
        id: 'recognized-repeat',
        text: 'Ты дура.',
        at: first.at + 29_999,
    })
    expect(relation()).toEqual(insulted)
    expect(
        society.history.knownIncidents(bran.id, undefined, player.actor.id)
    ).toEqual([])

    society.observeDialogue(leia, {
        ...first,
        id: 'recognized-in-time',
        text: 'Ты дура.',
        at: first.at + 30_000,
    })
    recordContextualRelationship(
        room,
        leia,
        { ...first, id: 'model-repeat', at: first.at + 30_001 },
        'insult'
    )
    expect(relation()).toMatchObject({ liking: -6, trust: -1, respect: -4 })
    expect(
        society.history.knownIncidents(leia.id).map(({ kind }) => kind)
    ).toEqual(['insult', 'contextual_insult'])
})

it('discards a delayed insult response after the closed whisper', async () => {
    player.send({ type: 'whisper', targetId: leia.id, text: 'Ты страшная.' })
    await vi.advanceTimersByTimeAsync(150)
    const turn = provider.turns[0]
    expect(turn?.context.relationshipUtteranceId).toBeDefined()
    player.send({ type: 'whisper_close' })
    turn?.resolve(
        npcReply(null, {
            speech: 'Ответ не должен дойти.',
            relationshipSignal: 'insult',
        })
    )
    await vi.advanceTimersByTimeAsync(150)
    expect(relation()).toEqual(neutral)
})
