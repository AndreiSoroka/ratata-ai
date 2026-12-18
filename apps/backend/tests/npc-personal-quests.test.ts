import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { memoryForCharacter } from '../src/ai/characterMinds'
import { buildNpcAiObservation } from '../src/ai/observation'
import {
    actor,
    authoredDecision,
    placeForConversation,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
})
afterEach(async () => {
    await stopCityBellAiFixtures()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function fixture() {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    const request = () =>
        required(f.provider.turns.at(-1)).resolve(
            npcReply(null, { informationRequest: { type: 'personal_quests' } })
        )
    return { ...f, mira, request }
}

it('answers an addressed public question about an empty journal only by whisper, with no copy for bystanders', async () => {
    const f = fixture()
    const other = joinScenarioRoom(f.room, 'Соседка')
    placeForConversation(f, f.mira, other)
    const baker = actor(f, 'npc_baker_1')
    baker.position = { ...f.mira.position }
    f.talk('Как идут мои дела?')
    await f.advance()
    const first = required(f.provider.turns[0]).context
    expect(first.events[0]).toMatchObject({
        channel: 'say',
        nearby: 'addressed',
    })
    expect(first.observation.contracts?.issuerQuests).toBeUndefined()
    expect(
        first.observation.contracts?.availableOrders?.length
    ).toBeGreaterThan(0)
    expect(first.observation.social?.whisper).toBeUndefined()
    f.request()
    await f.advance()
    const second = required(f.provider.turns[1])
    expect(second.context.personalQuests).toBe(true)
    expect(second.context.events[0]).toMatchObject({
        channel: 'whisper',
        senderId: f.player.actor.id,
    })
    expect(second.context.observation.contracts?.issuerQuests).toEqual([])
    const secret = 'Твой личный журнал пуст.'
    second.resolve(
        npcReply(null, { speech: secret, memory: 'Личный ответ о журнале.' })
    )
    await f.advance()
    const whispers = f.room.social.whispers
    expect(
        whispers
            .heardMessages(f.player.actor.id)
            .filter(({ text }) => text === secret)
    ).toHaveLength(1)
    expect(whispers.heardMessages(other.actor.id)).toEqual([])
    expect(f.speech()).toEqual([])
    expect(JSON.stringify(other.sent)).not.toContain(secret)
    expect(
        memoryForCharacter(baker)
            .entries()
            .some(({ text }) => text === secret)
    ).toBe(false)
    expect(
        memoryForCharacter(f.mira)
            .entries()
            .filter(({ text }) => text === secret)
    ).toMatchObject([{ channel: 'whisper', recipientId: f.player.actor.id }])
    expect(
        JSON.stringify(
            buildNpcAiObservation(
                f.room,
                f.mira,
                'city_coordinator',
                Date.now()
            )
        )
    ).not.toContain(secret)
    f.talk('Журнал теперь есть?')
    await f.advance()
    const next = required(f.provider.turns[2])
    expect(JSON.stringify(next.context)).not.toContain(secret)
    expect(next.context.memory).toBe('')
    next.resolve(npcReply(null, { speech: 'Да, он у меня.' }))
    await f.advance()
    expect(f.speech().map(({ text }) => text)).toEqual(['Да, он у меня.'])
    f.player.send({
        type: 'whisper',
        targetId: miraId,
        text: 'Напомни, что было в журнале?',
    })
    await f.advance()
    expect(required(f.provider.turns[3]).context.memory).toBe(
        'Личный ответ о журнале.'
    )
})

it('restricts personal contracts, deep memory and private incidents to the exact speaker', async () => {
    const f = fixture()
    const other = joinScenarioRoom(f.room, 'Соседка')
    placeForConversation(f, f.mira, other)
    const playerId = f.player.actor.id
    const history = f.room.social.society.history
    expect(
        history.record(
            {
                id: 'help-in-private',
                kind: 'help',
                actorId: playerId,
                targetId: miraId,
                locationId: f.mira.locationId,
                at: Date.now(),
                severity: 1,
                visibility: 'participants',
            },
            [miraId]
        )
    ).toBe(true)
    const secret = 'Мой знак — незабудка.'
    f.player.send({ type: 'whisper', targetId: miraId, text: secret })
    await f.advance()
    const original = required(f.provider.turns[0])
    expect(original.context.temperament?.speaker).toMatchObject({
        observerId: miraId,
        subjectId: playerId,
        relationship: history.relationship(miraId, playerId, Date.now()),
        reputation: history.knownReputation(
            miraId,
            f.mira.locationId,
            playerId
        ),
    })
    expect(original.context.temperament?.knownIncidents).toContainEqual(
        expect.objectContaining({ incidentId: 'help-in-private' })
    )
    original.resolve(
        npcReply(authoredDecision(playerId), { speech: 'Вот условия.' })
    )
    await f.advance()
    const offer = required(
        f.room.social.quests.snapshot(playerId, Date.now()).questOffer
    )
    f.player.send({
        type: 'quest_offer_answer',
        offerId: offer.id,
        revision: offer.revision,
        accept: true,
    })
    await f.advance()
    f.talk('Какие мои поручения ещё в силе?')
    await f.advance()
    const publicContext = required(f.provider.turns[1]).context
    expect(publicContext.observation.contracts?.issuerQuests).toBeUndefined()
    expect(JSON.stringify(publicContext)).not.toContain('help-in-private')
    expect(JSON.stringify(publicContext)).not.toContain(secret)
    f.request()
    await f.advance()
    const privateTurn = required(f.provider.turns[2])
    const personal = required(
        privateTurn.context.observation.contracts?.issuerQuests?.[0]
    )
    expect(personal.status).toBe('active')
    expect(JSON.stringify(publicContext)).not.toContain(personal.instanceId)
    privateTurn.resolve(npcReply(null, { speech: 'Заказ ещё действует.' }))
    await f.advance()
    other.send({
        type: 'whisper',
        targetId: miraId,
        text: 'Что ты знаешь об этом заказе?',
    })
    await f.advance()
    const foreign = required(f.provider.turns[3])
    expect(foreign.context.observation.contracts?.issuerQuests).toEqual([])
    foreign.resolve(
        npcReply(null, {
            informationRequest: { type: 'deep_memory', personId: playerId },
        })
    )
    await f.advance()
    const result = required(f.provider.turns[4]).context
    expect(result.informationResults?.contracts).toBeUndefined()
    for (const value of [
        personal.instanceId,
        secret,
        'help-in-private',
        'Заказ ещё действует.',
    ]) {
        expect(JSON.stringify(result)).not.toContain(value)
    }
})

it('filters private entries out of a public knowledge search', async () => {
    const f = fixture()
    const secret = 'Мой знак — незабудка.'
    f.player.send({ type: 'whisper', targetId: miraId, text: secret })
    await f.advance()
    required(f.provider.turns[0]).resolve(
        npcReply(null, { speech: 'Запомнила.' })
    )
    await f.advance()
    f.talk('Что тебе известно об этом цветке?')
    await f.advance()
    required(f.provider.turns[1]).resolve(
        npcReply(null, {
            informationRequest: {
                type: 'knowledge_search',
                query: 'незабудка',
            },
        })
    )
    await f.advance(1000)
    const result = required(f.provider.turns[2]).context
    expect(result.knowledge?.query).toBe('незабудка')
    expect(JSON.stringify(result)).not.toContain(secret)
})

it('does not open a private lookup for a broadcast without an addressee', async () => {
    const f = fixture()
    f.player.send({ type: 'chat', text: 'Все меня слышат?' })
    await f.advance()
    f.request()
    await f.advance()
    expect(f.provider.turns).toHaveLength(1)
    expect(f.room.social.whispers.heardMessages(f.player.actor.id)).toEqual([])
})

it('drops the private answer after losing whisper contact even within public range', async () => {
    const f = fixture()
    f.talk('Какие мои поручения?')
    await f.advance()
    f.request()
    await f.advance()
    const turn = required(f.provider.turns[1])
    f.player.actor.position = { ...f.mira.position, x: f.mira.position.x + 55 }
    await f.advance()
    turn.resolve(npcReply(null, { speech: 'Запоздалый ответ.' }))
    await f.advance()
    expect(f.room.social.whispers.heardMessages(f.player.actor.id)).toEqual([])
    expect(f.speech()).toEqual([])
    expect(JSON.stringify(memoryForCharacter(f.mira).entries())).not.toContain(
        'Запоздалый ответ.'
    )
})
