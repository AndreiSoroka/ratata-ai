import type { ServerMessage } from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { parseNpcAiConfig } from '../src/ai/config'
import type { GameCharacter } from '../src/game/character'
import type { GameRoom } from '../src/game/room'
import { controlledNpcProvider, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom, openScenarioRoom } from './scenarioRoomHelpers'

const merchantId = 'npc_merchant_1'
const smithId = 'npc_smith_1'

let room: GameRoom
let provider: ReturnType<typeof controlledNpcProvider>

afterEach(() => {
    room.stop()
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function startRoom(npcIds = [merchantId, smithId]): void {
    provider = controlledNpcProvider()
    room = openScenarioRoom({
        provider,
        config: parseNpcAiConfig(
            {
                proactive: false,
                npcs: npcIds.map((actorId) => ({ actorId, role: 'advisor' })),
            },
            true
        ),
    })
}

it('does not carry answers from an earlier question with identical text', async () => {
    startRoom()
    const alice = joinScenarioRoom(room, 'Conversation Alice')
    const smith = character(room, smithId)
    placeNear(room, merchantId, alice.actor, smith)
    const question = { type: 'chat', text: 'Привет!' } as const
    alice.send(question)
    await vi.advanceTimersByTimeAsync(100)
    provider.turns[0]?.resolve(npcReply(null, { speech: 'Добрый день!' }))
    await vi.advanceTimersByTimeAsync(100)
    const firstSmithTurn = provider.turns[1]
    expect(firstSmithTurn?.context.actorId).toBe(smithId)
    expect(firstSmithTurn?.context.nearbyReplies).toHaveLength(1)
    firstSmithTurn?.resolve(npcReply())
    await vi.advanceTimersByTimeAsync(100)

    placeNear(room, merchantId, alice.actor, smith)
    alice.send(question)
    await vi.advanceTimersByTimeAsync(100)
    const repeatedFirst = provider.turns[2]
    expect(repeatedFirst?.context.actorId).toBe(merchantId)
    repeatedFirst?.resolve(npcReply())
    await vi.advanceTimersByTimeAsync(100)
    const repeatedSmithTurn = provider.turns[3]
    expect(repeatedSmithTurn?.context.actorId).toBe(smithId)
    expect(repeatedSmithTurn?.context.events[0]?.id).not.toBe(
        firstSmithTurn?.context.events[0]?.id
    )
    expect(repeatedSmithTurn?.context.nearbyReplies).toBeUndefined()
})

it('omits a public reply that a wall prevented the next NPC from hearing', async () => {
    startRoom()
    const alice = joinScenarioRoom(room, 'Conversation Alice')
    const merchant = character(room, merchantId)
    const smith = character(room, smithId)
    placeNear(room, merchantId, alice.actor, smith)
    const navigation = room.navigationFor(merchant)
    const hasSpeechLine = navigation.hasSpeechLine.bind(navigation)
    vi.spyOn(navigation, 'hasSpeechLine').mockImplementation((from, to) =>
        from === smith.position && to === merchant.position
            ? false
            : hasSpeechLine(from, to)
    )

    alice.send({ type: 'chat', text: 'Что здесь происходит?' })
    await vi.advanceTimersByTimeAsync(100)
    const first = provider.turns[0]
    expect(first?.context.actorId).toBe(merchantId)
    first?.resolve(npcReply(null, { speech: 'Я сейчас занят.' }))
    await vi.advanceTimersByTimeAsync(100)

    expect(speech(alice.sent, merchantId)).toEqual(['Я сейчас занят.'])
    expect(provider.turns[1]?.context.actorId).toBe(smithId)
    expect(provider.turns[1]?.context.nearbyReplies).toBeUndefined()
})

it('omits an answer spoken while the next NPC was outside the location', async () => {
    startRoom()
    const alice = joinScenarioRoom(room, 'Conversation Alice')
    const smith = character(room, smithId)
    placeNear(room, merchantId, alice.actor, smith)
    const publishEvents = room.publishEvents.bind(room)
    vi.spyOn(room, 'publishEvents').mockImplementation((events) => {
        if (
            !events.some(
                (event) => event.kind === 'chat' && event.actorId === merchantId
            )
        ) {
            publishEvents(events)
            return
        }
        // The smith returns before the next turn, after missing the published answer.
        const locationId = smith.locationId
        smith.locationId = 'map-1-2'
        try {
            publishEvents(events)
        } finally {
            smith.locationId = locationId
        }
    })

    alice.send({ type: 'chat', text: 'Что здесь происходит?' })
    await vi.advanceTimersByTimeAsync(100)
    const first = provider.turns[0]
    expect(first?.context.actorId).toBe(merchantId)
    first?.resolve(npcReply(null, { speech: 'Я сейчас занят.' }))
    await vi.advanceTimersByTimeAsync(100)

    expect(speech(alice.sent, merchantId)).toEqual(['Я сейчас занят.'])
    expect(provider.turns[1]?.context.actorId).toBe(smithId)
    expect(provider.turns[1]?.context.nearbyReplies).toBeUndefined()
})

it('keeps a model whisper out of an audible NPC’s public reply context', async () => {
    startRoom()
    const alice = joinScenarioRoom(room, 'Conversation Alice')
    placeNear(room, merchantId, alice.actor, character(room, smithId))
    const secret = 'Я спрятал письмо под полом.'
    alice.send({
        type: 'whisper',
        targetId: merchantId,
        text: 'Где письмо?',
    })
    await vi.advanceTimersByTimeAsync(100)
    const whisper = provider.turns[0]
    expect(whisper?.context.nearbyReplies).toBeUndefined()
    whisper?.resolve(npcReply(null, { speech: secret }))
    await vi.advanceTimersByTimeAsync(100)
    expect(
        room.snapshot(undefined, alice.actor.locationId, alice.actor.id).social
            ?.privateMessages
    ).toContainEqual(expect.objectContaining({ text: secret }))

    alice.send({ type: 'chat', text: 'Что вы знаете про письмо?' })
    await vi.advanceTimersByTimeAsync(100)
    expect(provider.turns[1]?.context.actorId).toBe(merchantId)
    provider.turns[1]?.resolve(npcReply(null, { speech: null }))
    await vi.advanceTimersByTimeAsync(100)
    const smithTurn = provider.turns[2]
    expect(smithTurn?.context.actorId).toBe(smithId)
    expect(smithTurn?.context.nearbyReplies).toBeUndefined()
    expect(JSON.stringify(smithTurn?.context)).not.toContain(secret)
})

it('keeps the last three audible answers in publication order', async () => {
    const npcIds = [
        merchantId,
        smithId,
        'npc_cleric_1',
        'npc_veteran_1',
        'npc_princess_1',
    ]
    startRoom(npcIds)
    const alice = joinScenarioRoom(room, 'Conversation Alice')
    const actors = npcIds.map((id) => character(room, id))
    placeNear(room, merchantId, alice.actor, ...actors)
    const answers: Array<{
        speakerId: string
        speakerName: string
        text: string
    }> = []
    alice.send({ type: 'chat', text: 'Кто что думает?' })
    for (let index = 0; index < npcIds.length; index += 1) {
        await vi.advanceTimersByTimeAsync(100)
        const turn = provider.turns[index]
        expect(turn).toBeDefined()
        if (turn === undefined) {
            throw new Error('Missing turn for public reply')
        }
        expect(turn.context.nearbyReplies).toEqual(
            answers.length === 0 ? undefined : answers.slice(-3)
        )
        const speaker = character(room, turn.context.actorId)
        const text = `Мой ответ номер ${String(index + 1)}.`
        turn.resolve(npcReply(null, { speech: text }))
        answers.push({
            speakerId: speaker.id,
            speakerName: speaker.nickname,
            text,
        })
    }
    await vi.advanceTimersByTimeAsync(100)
    expect(new Set(answers.map(({ speakerId }) => speakerId)).size).toBe(5)
})

function speech(
    messages: ServerMessage[],
    npcId: string
): Array<string | undefined> {
    return messages.flatMap((message) =>
        message.type === 'event' &&
        message.event.kind === 'chat' &&
        message.event.actorId === npcId
            ? [message.event.text]
            : []
    )
}

function placeNear(
    room: GameRoom,
    npcId: string,
    ...actors: GameCharacter[]
): void {
    const npc = character(room, npcId)
    for (const actor of actors) {
        // Place participants for unit testing the conversation queue.
        actor.position = { ...npc.position }
        actor.locationId = npc.locationId
    }
}

function character(room: GameRoom, npcId: string): GameCharacter {
    const npc = room.getCharacter(npcId)
    if (npc === undefined) {
        throw new Error('Missing conversation target')
    }
    return npc
}
