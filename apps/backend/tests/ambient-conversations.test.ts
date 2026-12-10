import {
    type GameEventPayload,
    type ServerMessage,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { getNpcRecorder } from '../src/ai/adminTurns'
import type { NpcAmbientConversationReply } from '../src/ai/ambientConversationProtocol'
import { memoryForCharacter } from '../src/ai/characterMinds'
import { parseNpcAiConfig } from '../src/ai/config'
import type { NpcAiProvider } from '../src/ai/types'
import type { GameCharacter } from '../src/game/character'
import { NavigationService } from '../src/game/navigation'
import type { GameRoom } from '../src/game/room'
import { roomTickMs } from '../src/game/worldClock'
import { createCityTestRoom } from './cityRoomFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const merchantId = 'npc_merchant_1'
const scholarId = 'npc_scholar_1'
const overhearerId = 'npc_cleric_1'
const transcript: NpcAmbientConversationReply = {
    lines: [
        { speaker: 0, text: 'Утром я разбирал мешки с зерном.' },
        { speaker: 1, text: 'После обеда загляну к возчику.' },
        { speaker: 0, text: 'Спроси у него про починку колеса.' },
    ],
}
const sceneTexts = transcript.lines.map(({ text }) => text)
const foregroundReply = 'Я тебя слышу. Что случилось?'
let room: GameRoom | undefined

afterEach(() => {
    room?.stop()
    room = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function fixture(
    overrides: Partial<NpcAiProvider> = {},
    maxCallsPerMinute = 20
) {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    let wall = 1_000
    vi.setSystemTime(wall)
    // Advance the room clock while running only the ticks the scenario observes.
    const tick = (elapsed = roomTickMs) => {
        wall += elapsed
        return vi.advanceTimersByTimeAsync(roomTickMs)
    }
    const startScene = async () => {
        await tick()
        await tick(30_000)
        await tick()
    }
    const provider = {
        decide: vi.fn<NpcAiProvider['decide']>().mockResolvedValue({
            decision: null,
            speech: foregroundReply,
            memory: '',
            done: true,
            waitMs: 0,
        }),
        decideAmbientConversation: vi
            .fn<NonNullable<NpcAiProvider['decideAmbientConversation']>>()
            .mockResolvedValue(transcript),
        decideAmbientMemory: vi
            .fn<NonNullable<NpcAiProvider['decideAmbientMemory']>>()
            .mockImplementation(({ actorId, lines }) =>
                Promise.resolve({
                    summary: `${actorId}: ${lines.at(-1)?.text ?? ''}`,
                    sourceIndexes: [lines.length - 1],
                })
            ),
        ...overrides,
    }
    const width = 80
    const navigation = new NavigationService({
        id: 'ambient-test-city',
        width,
        height: 80,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array.from({ length: width * 80 }, (_, i) => i % width === 15),
        solidLayerNames: [],
    })
    const activeRoom = createCityTestRoom(navigation, {
        emptyWorldMode: 'online_ai',
        worldClock: () => wall,
        ai: {
            config: parseNpcAiConfig(
                {
                    limits: { maxCallsPerMinute },
                    npcs: [
                        { actorId: merchantId, role: 'advisor' },
                        { actorId: overhearerId, role: 'advisor' },
                    ],
                },
                true
            ),
            provider,
        },
    })
    room = activeRoom
    const merchant = actor(activeRoom, merchantId)
    const scholar = actor(activeRoom, scholarId)
    const overhearer = actor(activeRoom, overhearerId)
    for (const resident of activeRoom.charactersFor(merchant)) {
        if (![merchant, scholar, overhearer].includes(resident)) {
            resident.tags.add('offline')
        }
    }
    merchant.position = { x: 272, y: 296 }
    scholar.position = { x: 304, y: 296 }
    overhearer.position = { x: 288, y: 362 }
    activeRoom.start()
    return {
        room: activeRoom,
        provider,
        merchant,
        scholar,
        overhearer,
        tick,
        startScene,
    }
}

function actor(world: GameRoom, id: string): GameCharacter {
    const character = world.getCharacter(id)
    if (character === undefined) {
        throw new Error(`Missing fixture actor ${id}`)
    }
    return character
}

function listener(world: GameRoom, name: string, x: number, y: number) {
    const player = joinScenarioRoom(world, name)
    player.actor.position = { x, y }
    return player
}

function heard(sent: ServerMessage[]): GameEventPayload[] {
    return sent.flatMap((message) =>
        message.type === 'event' &&
        message.event.kind === 'chat' &&
        message.event.voice === 'ambient'
            ? [message.event]
            : []
    )
}

function ambientTurn(world: GameRoom) {
    const recorder = getNpcRecorder(world)
    const row = recorder
        .list(merchantId)
        .items.find((item) => item.kind === 'ambient_conversation')
    if (row === undefined) {
        throw new Error('Expected an ambient turn')
    }
    return recorder.detail(merchantId, row.id)
}

it('records each spoken line without an observer, then sends only live audible lines and independently recalls both views', async () => {
    const { room, provider, merchant, scholar, overhearer, tick } = fixture()
    const recorder = getNpcRecorder(room)
    recorder.setRecording(true)
    const approaching = listener(room, 'Walker', 312, 430)
    const distant = listener(room, 'Far listener', 340, 620)
    const behindWall = listener(room, 'Wall listener', 232, 296)

    await tick()
    await tick(29_950)
    expect(provider.decideAmbientConversation).not.toHaveBeenCalled()
    await tick(50)
    await tick()
    expect(provider.decideAmbientConversation).toHaveBeenCalledTimes(1)
    expect(heard(approaching.sent)).toEqual([])
    expect(
        memoryForCharacter(scholar).context(merchant.id, '').recent
    ).toMatchObject([
        {
            text: sceneTexts[0],
            senderId: merchant.id,
            conversationPartnerId: scholar.id,
        },
    ])
    expect(
        memoryForCharacter(overhearer).lastConversationAt(merchant.id)
    ).toBeUndefined()
    expect(
        memoryForCharacter(overhearer).deep(merchant.id).messages
    ).toMatchObject([{ text: sceneTexts[0] }])

    approaching.send({ type: 'move_to', target: { x: 296, y: 327 } })
    for (let frame = 0; frame < 12; frame++) {
        await tick(250)
    }
    await tick(4_000)
    await tick(4_000)
    await tick()

    expect(heard(approaching.sent).map((event) => event.text)).toEqual(
        sceneTexts.slice(1)
    )
    expect(heard(distant.sent)).toEqual([])
    expect(heard(behindWall.sent)).toEqual([])
    expect(provider.decide).not.toHaveBeenCalled()
    expect(provider.decideAmbientMemory).toHaveBeenCalledTimes(2)
    expect(recorder.list(merchant.id).items).toMatchObject([
        { kind: 'ambient_memory', status: 'accepted' },
        { kind: 'ambient_conversation', status: 'completed' },
    ])
    expect(recorder.list(scholar.id).items).toMatchObject([
        { kind: 'ambient_memory', status: 'accepted' },
    ])
    expect(provider.decideAmbientMemory).toHaveBeenCalledWith(
        expect.objectContaining({
            actorId: merchant.id,
            partnerName: scholar.nickname,
            lines: [{ text: sceneTexts[1] }],
        }),
        expect.anything(),
        expect.anything()
    )
    expect(provider.decideAmbientMemory).toHaveBeenCalledWith(
        expect.objectContaining({
            actorId: scholar.id,
            partnerName: merchant.nickname,
            lines: [{ text: sceneTexts[0] }, { text: sceneTexts[2] }],
        }),
        expect.anything(),
        expect.anything()
    )
    expect(memoryForCharacter(merchant).deep(scholar.id).summary).toBe(
        `${merchant.id}: ${transcript.lines[1]?.text ?? ''}`
    )
    const scholarMemory = memoryForCharacter(scholar).deep(merchant.id)
    expect(scholarMemory.summary).toBe(
        `${scholar.id}: ${transcript.lines[2]?.text ?? ''}`
    )
    expect(scholarMemory.messages?.map(({ text }) => text)).toEqual(sceneTexts)
    const events = ambientTurn(room)?.events ?? []
    expect(
        events
            .filter((event) => event.category === 'speech_delivered')
            .map((event) => event.receiptId)
    ).toEqual(scholarMemory.messages?.map((entry) => entry.id))
    expect(events.at(-1)?.category).toBe('action_completed')
    for (const text of sceneTexts) {
        expect(JSON.stringify(events)).not.toContain(text)
    }
    expect(scholarMemory.sourceMessageIds).toEqual([
        scholarMemory.messages?.[0]?.id,
        scholarMemory.messages?.[2]?.id,
    ])
    await tick(1_000)
    expect(heard(approaching.sent).map((event) => event.text)).toEqual(
        sceneTexts.slice(1)
    )
    expect(provider.decideAmbientConversation).toHaveBeenCalledTimes(1)
})

it('interrupts playback for a direct player question and processes only the spoken prefix', async () => {
    const { room, provider, merchant, scholar, tick, startScene } = fixture()
    getNpcRecorder(room).setRecording(true)
    const player = listener(room, 'Direct listener', 280, 326)
    await startScene()
    expect(heard(player.sent).map((event) => event.text)).toEqual(
        sceneTexts.slice(0, 1)
    )

    player.send({
        type: 'whisper',
        targetId: merchant.id,
        text: 'Могу я задать вопрос?',
    })
    await tick(12_000)
    await tick()

    expect(provider.decide).toHaveBeenCalledTimes(1)
    expect(heard(player.sent).map((event) => event.text)).toEqual(
        sceneTexts.slice(0, 1)
    )
    const turn = ambientTurn(room)
    expect(turn?.status).toBe('cancelled')
    expect(turn?.events.map((event) => event.category)).toEqual([
        'draft_queued',
        'speech_delivered',
        'action_cancelled',
    ])
    expect(JSON.stringify(turn)).not.toContain('Могу я задать вопрос?')
    expect(provider.decideAmbientMemory).toHaveBeenCalledTimes(1)
    expect(provider.decideAmbientMemory).toHaveBeenCalledWith(
        expect.objectContaining({
            actorId: scholar.id,
            lines: [{ text: sceneTexts[0] }],
        }),
        expect.anything(),
        expect.anything()
    )
    expect(memoryForCharacter(scholar).deep(merchant.id).summary).toBe(
        `${scholar.id}: ${transcript.lines[0]?.text ?? ''}`
    )
})

it('releases the model slot for a player outside the scene even if an aborted provider answers late', async () => {
    const late = Promise.withResolvers<NpcAmbientConversationReply>()
    const generation = vi
        .fn<NonNullable<NpcAiProvider['decideAmbientConversation']>>()
        .mockReturnValue(late.promise)
    const { room, provider, merchant, scholar, overhearer, tick, startScene } =
        fixture({
            decideAmbientConversation: generation,
        })
    const player = listener(room, 'Priority listener', 280, 352)
    await startScene()
    expect(generation).toHaveBeenCalledTimes(1)

    player.send({
        type: 'whisper',
        targetId: overhearer.id,
        text: 'Вы свободны?',
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(generation.mock.calls[0]?.[2].aborted).toBe(true)
    expect(provider.decide).toHaveBeenCalledTimes(1)
    late.resolve(transcript)
    await tick(12_000)
    await tick()
    expect(heard(player.sent)).toEqual([])
    expect(provider.decideAmbientMemory).not.toHaveBeenCalled()
    expect(memoryForCharacter(scholar).deep(merchant.id).status).toBe(
        'not_known'
    )
})

it('does not spend a foreground reservation on ambient calls when the background budget is empty', async () => {
    const { room, provider, merchant, tick, startScene } = fixture({}, 1)
    const player = listener(room, 'Budget listener', 280, 326)
    await startScene()
    expect(provider.decideAmbientConversation).not.toHaveBeenCalled()

    player.send({
        type: 'whisper',
        targetId: merchant.id,
        text: 'Вы свободны?',
    })
    await tick()
    expect(provider.decide).toHaveBeenCalledTimes(1)
})

it('keeps a newer personal note when a previous memory response arrives late', async () => {
    const late = Promise.withResolvers<{
        summary: string
        sourceIndexes: number[]
    }>()
    const recall = vi
        .fn<NonNullable<NpcAiProvider['decideAmbientMemory']>>()
        .mockImplementation(({ actorId }) =>
            actorId === scholarId
                ? late.promise
                : Promise.resolve({ summary: null, sourceIndexes: [] })
        )
    const { room, merchant, scholar, tick, startScene } = fixture({
        decideAmbientMemory: recall,
    })
    listener(room, 'Quiet listener', 340, 620)
    await startScene()
    await tick(4_000)
    await tick(4_000)
    await tick()
    expect(recall).toHaveBeenCalledTimes(2)
    const mind = memoryForCharacter(scholar)
    const last = mind.context(merchant.id, '').recent.at(-1)
    if (last?.senderId !== merchant.id) {
        throw new Error('The last line was never heard')
    }
    const newerNote = 'Он попросил расспросить возчика о ремонте колеса.'
    expect(
        mind.updatePerson(
            {
                personId: merchant.id,
                throughMessageId: last.id,
                sourceMessageIds: [last.id],
                text: newerNote,
            },
            merchant.id
        )
    ).toBe(true)
    late.resolve({ summary: 'Запоздалая заметка.', sourceIndexes: [1] })
    await tick()
    await tick()
    expect(mind.deep(merchant.id).summary).toBe(newerNote)
    expect(mind.deep(merchant.id).sourceMessageIds).toEqual([last.id])
})

it('waits for a full first interval after autonomy resumes', async () => {
    const { room, provider, tick } = fixture()
    const first = listener(room, 'Short visit', 340, 620)
    await tick()
    await tick(950)
    room.handleClose(first.socket)
    await tick(35_000)
    expect(provider.decideAmbientConversation).not.toHaveBeenCalled()

    listener(room, 'Second visit', 340, 620)
    await tick()
    await tick(29_950)
    expect(provider.decideAmbientConversation).not.toHaveBeenCalled()
    await tick(50)
    await tick()
    expect(provider.decideAmbientConversation).toHaveBeenCalledTimes(1)
})

it('clears an in-flight trace without stopping playback or reviving the removed turn', async () => {
    const { room, tick, startScene, provider } = fixture()
    const recorder = getNpcRecorder(room)
    recorder.setRecording(true)
    const player = listener(room, 'Слушатель', 280, 326)
    await startScene()
    expect(ambientTurn(room)?.status).toBe('started')
    recorder.setRecording(false)
    recorder.clear()
    await tick(8000)
    await tick(8000)
    await tick()
    expect(heard(player.sent).map((event) => event.text)).toEqual(sceneTexts)
    expect(provider.decideAmbientMemory).toHaveBeenCalledTimes(2)
    expect(recorder.status()).toMatchObject({ count: 0, bytes: 0 })
})

it.each([false, true])(
    'cancels a queued or active scene once on shutdown, playback started %s',
    async (started) => {
        const { room, tick, provider } = fixture()
        getNpcRecorder(room).setRecording(true)
        const player = listener(room, 'Слушатель', 280, 326)
        await tick()
        await tick(30_000)
        if (started) {
            await tick()
        }
        expect(ambientTurn(room)?.status).toBe(started ? 'started' : 'accepted')
        room.stop()
        await tick(10_000)
        expect(ambientTurn(room)?.status).toBe('cancelled')
        expect(
            ambientTurn(room)?.events.filter(
                (event) => event.category === 'action_cancelled'
            )
        ).toHaveLength(1)
        expect(provider.decideAmbientMemory).not.toHaveBeenCalled()
        expect(heard(player.sent)).toHaveLength(started ? 1 : 0)
    }
)
