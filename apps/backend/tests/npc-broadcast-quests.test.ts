import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { memoryForCharacter } from '../src/ai/characterMinds'
import { parseNpcAiReply } from '../src/ai/npcCliProtocol'
import { buildNpcInstructions } from '../src/ai/npcInstructions'
import type { NpcQuestIntent } from '../src/ai/types'
import {
    actor,
    placeForConversation,
    questId,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { giveHearts } from './cityBellFixture'
import { boardOffer } from './cityBellQuestFixture'
import { kaplyaId, miraId, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'
import { receivedSnapshot } from './snapshotTestHelpers'

const bakerId = 'npc_baker_1'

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

function fixture(crowd = false) {
    const f = setup(
        miraId,
        'city_coordinator',
        crowd ? 'active' : 'silent',
        false,
        crowd
            ? [
                  { actorId: kaplyaId, role: 'companion' },
                  { actorId: bakerId, role: 'advisor' },
              ]
            : []
    )
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    const view = () => receivedSnapshot(f.player.sent).social
    async function accept(id: string) {
        await boardOffer(f, 'Покажи заказ.', id)
        const offer = required(view()?.questOffer)
        f.player.send({
            type: 'quest_offer_answer',
            offerId: offer.id,
            revision: offer.revision,
            accept: true,
        })
        await f.advance()
    }
    async function inquire(text: string, intent: NpcQuestIntent) {
        if (crowd) {
            for (const id of [kaplyaId, bakerId]) {
                const listener = actor(f, id)
                listener.position = { ...mira.position }
                listener.locationId = mira.locationId
            }
        }
        const index = f.provider.turns.length
        f.player.send({ type: 'chat', text })
        await f.advance()
        const first = required(f.provider.turns[index])
        expect(first.context.actorId).toBe(miraId)
        expect(first.context.events[0]).toMatchObject({
            channel: 'say',
            nearby: 'broadcast',
            questBroadcast: true,
        })
        expect(first.context.questLookup).toBe('available')
        expect(first.context.observation.contracts).toBeUndefined()
        expect(buildNpcInstructions(first.context)).toContain('personal_quests')
        first.resolve(
            npcReply(null, {
                informationRequest: { type: 'personal_quests', intent },
            })
        )
        await f.advance()
        const second = required(f.provider.turns[index + 1])
        expect(second.context.personalQuests).toBe(true)
        expect(second.context.events[0]).toMatchObject({
            channel: 'whisper',
            questIntent: intent,
            senderId: f.player.actor.id,
        })
        expect(second.context.observation.social?.issuerQuests).toBeUndefined()
        expect(second.context.observation.social?.whisper).toBeUndefined()
        return {
            ...second,
            contracts: required(second.context.observation.contracts),
        }
    }
    return { ...f, mira, view, accept, inquire, targetId: f.player.actor.id }
}

it('gives Mira the first turn and opens a private guild hand-in despite listeners and an unaccepted offer', async () => {
    const f = fixture(true)
    const other = joinScenarioRoom(f.room, 'Фандю')
    placeForConversation(f, f.mira, other)
    await f.accept('slime_hunt')
    await boardOffer(f, 'А какие условия по скелетам?', 'skeleton_hunt')
    giveHearts(f.player.actor)
    const answer = await f.inquire('Я сделал квест', 'turn_in')
    expect(answer.context.events[0]).toMatchObject({ ambiguous: true })
    expect(answer.contracts.questOffer?.guildQuestId).toBe('skeleton_hunt')
    expect(answer.contracts.issuerQuests).toMatchObject([
        {
            id: 'slime_hunt',
            status: 'ready',
            progress: [3],
            rewardGold: 30,
            objectives: [
                { kind: 'deliver', itemId: 'slime_heart', quantity: 3 },
            ],
        },
    ])
    const { instanceId } = required(answer.contracts.issuerQuests?.[0])
    const secret = 'Вижу три сердца. Сверим условия Зачистки.'
    answer.resolve(
        npcReply(
            { type: 'quest_turn_in_request', targetId: f.targetId, instanceId },
            { speech: secret }
        )
    )
    await f.advance()
    expect(f.view()?.questTurnIn).toMatchObject({
        instanceId,
        canConfirm: true,
    })
    expect(receivedSnapshot(f.player.sent).adventure?.gold).toBe(0)
    expect(f.view()?.privateMessages).toContainEqual(
        expect.objectContaining({ text: secret })
    )
    expect(JSON.stringify(other.sent)).not.toContain(secret)
    expect(receivedSnapshot(other.sent).social?.questTurnIn).toBeNull()
    for (const id of [kaplyaId, bakerId]) {
        const listener = required(f.provider.turns.at(-1))
        expect(listener.context.actorId).toBe(id)
        expect(listener.context.events[0]).toMatchObject({
            channel: 'say',
            text: 'Я сделал квест',
            ambiguous: true,
        })
        expect(listener.context.observation.contracts).toBeUndefined()
        expect(listener.context.questLookup).toBeUndefined()
        expect(JSON.stringify(listener.context)).not.toContain(secret)
        expect(
            JSON.stringify(memoryForCharacter(actor(f, id)).entries())
        ).not.toContain(secret)
        listener.resolve(
            npcReply(null, {
                informationRequest: {
                    type: 'personal_quests',
                    intent: 'progress',
                },
            })
        )
        await f.advance()
    }
    expect(f.provider.turns).toHaveLength(6)
})

it('retains the private choice for the same speaker when both jobs require the same hearts', async () => {
    const f = fixture()
    await f.accept('slime_hunt')
    await f.accept(questId)
    giveHearts(f.player.actor)
    const question = await f.inquire('Принёс сердца.', 'turn_in')
    const jobs = required(question.contracts.issuerQuests)
    expect(jobs.filter((job) => job.status === 'ready')).toHaveLength(2)
    const choices = jobs.map(({ instanceId, revision }) => ({
        id: instanceId,
        revision,
    }))
    question.resolve(
        npcReply(
            { type: 'quest_clarify', targetId: f.targetId, choices },
            { speech: 'Для Колокола или для Зачистки?' }
        )
    )
    await f.advance()
    expect(f.view()?.questTurnIn).toBeNull()
    const other = joinScenarioRoom(f.room, 'Другой герой')
    placeForConversation(f, f.mira, other)
    other.send({ type: 'whisper', targetId: miraId, text: 'Для Колокола.' })
    await f.advance()
    const unrelated = required(f.provider.turns.at(-1))
    expect(
        unrelated.context.observation.contracts?.clarification
    ).toBeUndefined()
    unrelated.resolve(npcReply())
    await f.advance()
    const answer = await f.inquire('Для Зачистки', 'turn_in')
    expect(answer.contracts.clarification?.choices).toEqual(choices)
    const { instanceId } = required(jobs.find((job) => job.id === 'slime_hunt'))
    answer.resolve(
        npcReply(
            { type: 'quest_turn_in_request', targetId: f.targetId, instanceId },
            { speech: 'Тогда за Зачистку.' }
        )
    )
    await f.advance()
    expect(f.view()?.questTurnIn).toMatchObject({
        instanceId,
        canConfirm: true,
        rewardGold: 30,
    })
})

it('shows actual grain terms from the board without accepting on behalf of the speaker', async () => {
    const f = fixture(true)
    const objective = {
        kind: 'deliver' as const,
        itemId: 'grain' as const,
        quantity: 4,
        recipientId: miraId,
    }
    expect(
        f.room.social.quests.decide(
            f.mira,
            {
                type: 'quest_board_publish',
                draft: {
                    title: 'Запасы пшеницы',
                    description: 'Доставить зерно Мире.',
                    objectives: [objective],
                    rewardGold: 18,
                    rewardItems: [],
                    funding: 'city',
                },
            },
            Date.now(),
            { cityReviewIntervalMs: 60_000 }
        ).accepted
    ).toBe(true)
    const answer = await f.inquire('Дай мне зерно доставить', 'offer')
    const order = required(
        answer.contracts.availableOrders?.find(
            (job) => job.source === 'published'
        )
    )
    expect(order.objectives).toEqual([objective])
    answer.resolve(
        npcReply(
            {
                type: 'quest_board_offer',
                targetId: f.targetId,
                orderId: order.id,
                revision: order.revision,
            },
            { speech: 'Нужно четыре зерна. Плачу восемнадцать золотых.' }
        )
    )
    await f.advance()
    expect(f.view()?.questOffer).toMatchObject({
        rewardGold: 18,
        objectives: [objective],
    })
    expect(f.view()?.quests).toEqual([])
    expect(f.view()?.questTurnIn).toBeNull()
})

it('rejects a fabricated board ID and its associated promise', async () => {
    const f = fixture()
    const answer = await f.inquire('Хочу доставить зерно', 'offer')
    const speech = 'Обещаю золото за зерно.'
    answer.resolve(
        npcReply(
            {
                type: 'quest_board_offer',
                targetId: f.targetId,
                orderId: 'invented',
                revision: 1,
            },
            { speech }
        )
    )
    await f.advance()
    expect(f.view()?.questOffer).toBeNull()
    expect(JSON.stringify(f.player.sent)).not.toContain(speech)
})

it('does not turn a progress lookup into a hand-in', async () => {
    const f = fixture()
    const secret = 'Никому не говори про тайную тропу.'
    f.player.send({ type: 'whisper', targetId: miraId, text: secret })
    await f.advance()
    required(f.provider.turns[0]).resolve(
        npcReply(null, { speech: 'Хорошо.', memory: secret })
    )
    await f.advance()
    const answer = await f.inquire('Как с моим заданием?', 'progress')
    expect(JSON.stringify(answer.context)).not.toContain(secret)
    expect(answer.context.taskConsent?.allowed).toEqual(['none'])
    expect(answer.context.observation.capabilities?.intentions).toEqual([
        'quest_clarify',
    ])
    const speech = 'Отдавай сердца!'
    answer.resolve(
        npcReply(
            {
                type: 'quest_turn_in_request',
                targetId: f.targetId,
                instanceId: questId,
            },
            { speech }
        )
    )
    await f.advance()
    expect(f.view()?.questTurnIn).toBeNull()
    expect(JSON.stringify(f.player.sent)).not.toContain(speech)
})

it('prevents a scoped response from accepting an unrelated errand or publishing its speech', async () => {
    const f = fixture(true)
    const answer = await f.inquire('Пора сдавать.', 'turn_in')
    const speech = 'Всё бросаю, бегу.'
    answer.resolve(
        npcReply(null, { speech, taskAcceptance: 'accept', done: false })
    )
    await f.advance()
    expect(JSON.stringify(f.player.sent)).not.toContain(speech)
    expect(f.view()?.questTurnIn).toBeNull()
})

it('cancels the private hand-in if the player leaves whisper range during the second step', async () => {
    const f = fixture()
    await f.accept('slime_hunt')
    const answer = await f.inquire('Сдаю Зачистку.', 'turn_in')
    f.player.actor.position = { ...f.mira.position, x: f.mira.position.x + 55 }
    await f.advance()
    const speech = 'Передай мне три сердца.'
    answer.resolve(
        npcReply(
            {
                type: 'quest_turn_in_request',
                targetId: f.targetId,
                instanceId: required(answer.contracts.issuerQuests?.[0])
                    .instanceId,
            },
            { speech }
        )
    )
    await f.advance()
    expect(answer.signal.aborted).toBe(true)
    expect(f.view()?.questTurnIn).toBeNull()
    expect(JSON.stringify(f.player.sent)).not.toContain(speech)
})

it.each([
    { via: 'name', message: { type: 'chat', text: 'Мира, сдаю Зачистку.' } },
    {
        via: 'focus',
        message: {
            type: 'chat',
            focusKey: 'character:' + miraId,
            text: 'Сдаю Зачистку.',
        },
    },
    {
        via: 'panel',
        message: {
            type: 'companion_request',
            targetId: miraId,
            request: 'talk',
            text: 'Сдаю Зачистку.',
        },
    },
    {
        via: 'whisper',
        message: { type: 'whisper', targetId: miraId, text: 'Сдаю Зачистку.' },
    },
] as const)(
    'shows missing trophies via $via and keeps one authoritative contract list',
    async ({ message }) => {
        const f = fixture()
        await f.accept('slime_hunt')
        giveHearts(f.player.actor, 1)
        f.player.send(message)
        await f.advance()
        if (message.type === 'chat') {
            const first = required(f.provider.turns[1])
            expect(first.context.events[0]).toMatchObject({
                nearby: 'addressed',
            })
            expect(
                first.context.observation.contracts?.issuerQuests
            ).toBeUndefined()
            first.resolve(
                npcReply(null, {
                    informationRequest: {
                        type: 'personal_quests',
                        intent: 'turn_in',
                    },
                })
            )
            await f.advance()
        }
        const answer = required(f.provider.turns.at(-1))
        expect(answer.context.observation.social?.issuerQuests).toBeUndefined()
        const job = required(
            answer.context.observation.contracts?.issuerQuests?.[0]
        )
        expect(job).toMatchObject({
            id: 'slime_hunt',
            progress: [1],
            status: 'active',
        })
        answer.resolve(
            npcReply(
                {
                    type: 'quest_turn_in_request',
                    targetId: f.targetId,
                    instanceId: job.instanceId,
                },
                { speech: 'Нужно ещё два сердца.' }
            )
        )
        await f.advance()
        expect(f.view()?.questTurnIn).toMatchObject({
            canConfirm: false,
            missingItems: [
                { itemId: 'slime_heart', available: 1, required: 3 },
            ],
        })
        expect(f.provider.turns).toHaveLength(message.type === 'chat' ? 3 : 2)
    }
)

it('shows the shared job but withholds leader rights from the participant requesting hand-in', async () => {
    const f = fixture()
    const other = joinScenarioRoom(f.room, 'Фандю')
    placeForConversation(f, f.mira, other)
    f.player.send({ type: 'party_invite', targetId: other.actor.id })
    await f.advance()
    const invitation = required(
        receivedSnapshot(other.sent).party?.invitations[0]
    )
    other.send({
        type: 'party_answer',
        invitationId: invitation.id,
        accept: true,
    })
    await f.advance()
    await f.accept('slime_hunt')
    giveHearts(f.player.actor)
    other.send({ type: 'chat', text: 'Сдаю Зачистку.' })
    await f.advance()
    required(f.provider.turns[1]).resolve(
        npcReply(null, {
            informationRequest: { type: 'personal_quests', intent: 'turn_in' },
        })
    )
    await f.advance()
    const answer = required(f.provider.turns[2])
    expect(answer.context.observation.contracts).toMatchObject({
        isPartyLeader: false,
        issuerQuests: [{ id: 'slime_hunt', status: 'ready' }],
    })
    const speech = 'Сдать поручение должен глава отряда.'
    answer.resolve(npcReply(null, { speech }))
    await f.advance()
    expect(receivedSnapshot(other.sent).social?.privateMessages).toContainEqual(
        expect.objectContaining({ text: speech })
    )
    expect(JSON.stringify(f.player.sent)).not.toContain(speech)
    expect(f.view()?.questTurnIn).toBeNull()
    expect(receivedSnapshot(other.sent).social?.questTurnIn).toBeNull()
})

it('only suggests approaching when the public speaker is outside whisper range', async () => {
    const f = fixture()
    f.player.actor.position = { ...f.mira.position, x: f.mira.position.x + 55 }
    f.player.send({ type: 'chat', text: 'Мой квест готов!' })
    await f.advance()
    const turn = required(f.provider.turns[0])
    expect(turn.context.questLookup).toBe('approach')
    expect(turn.context.observation.contracts).toBeUndefined()
    const speech = 'Подойди поближе.'
    turn.resolve(npcReply(null, { speech }))
    await f.advance()
    expect(f.speech().map((event) => event.text)).toEqual([speech])
    expect(f.view()?.questTurnIn).toBeNull()
})

it('parses only the three scoped lookup intents without client-selected speakers', () => {
    const parse = (fields: Record<string, unknown>) =>
        parseNpcAiReply({
            ...npcReply(),
            informationRequest: { type: 'personal_quests', ...fields },
        })
    expect(parse({}).informationRequest).toEqual({ type: 'personal_quests' })
    for (const intent of ['progress', 'offer', 'turn_in']) {
        expect(parse({ intent }).informationRequest).toEqual({
            type: 'personal_quests',
            intent,
        })
    }
    expect(() => parse({ intent: 'approve' })).toThrow()
    expect(() => parse({ intent: 'progress', targetId: 'other' })).toThrow()
})
