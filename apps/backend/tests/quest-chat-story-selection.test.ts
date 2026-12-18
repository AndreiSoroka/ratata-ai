import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
    actor,
    placeForConversation,
    questId,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { giveHearts } from './cityBellFixture'
import { bellHandIn, boardOffer, questTurn } from './cityBellQuestFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'
import { receivedSnapshot } from './snapshotTestHelpers'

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

function clientView(f: ReturnType<typeof setup>) {
    return receivedSnapshot(f.player.sent)
}

it('opens the recently selected story quest after acceptance without asking for its name again', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    f.talk('Хочу взять «Сердца для колокола памяти»')
    await f.advance()
    expect(clientView(f).social?.questOffer).toBeNull()
    const turn = required(f.provider.turns[0])
    const order = required(
        turn.context.observation.contracts?.availableOrders?.find(
            (entry) => entry.id === questId
        )
    )
    turn.resolve(
        npcReply(
            {
                type: 'quest_board_offer',
                targetId: f.player.actor.id,
                orderId: order.id,
                revision: order.revision,
            },
            { taskAcceptance: 'none', speech: 'Вот условия для колокола.' }
        )
    )
    await f.advance()
    const offer = required(clientView(f).social?.questOffer)
    f.player.send({
        type: 'quest_offer_answer',
        offerId: offer.id,
        revision: offer.revision,
        accept: true,
    })
    await f.advance()
    await bellHandIn(f, 'хочу сдать этот квест')
    const prompt = required(clientView(f).social?.questTurnIn)
    expect(prompt).toMatchObject({
        instanceId: 'story:' + f.player.actor.id + ':' + questId,
        canConfirm: false,
    })
    giveHearts(f.player.actor)
    await bellHandIn(f, 'еще раз хочу сдать квест')
    expect(clientView(f).social?.questTurnIn).toMatchObject({
        id: prompt.id,
        canConfirm: true,
    })
    expect(f.provider.turns).toHaveLength(5)
})

it('lets a fresh model reply open a canonical delivery prompt without completing it', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    f.talk('Мира, вот заказ для колокола, забери его.')
    await f.advance()
    required(f.provider.turns[0]).resolve(
        npcReply(
            {
                type: 'quest_turn_in_request',
                targetId: f.player.actor.id,
                instanceId: questId,
            },
            {
                taskAcceptance: 'none',
                speech: 'Вот условия доставки.',
            }
        )
    )
    await f.advance()
    expect(clientView(f).social?.questTurnIn).toMatchObject({
        instanceId: questId,
        preAcceptance: true,
        canConfirm: false,
    })
    expect(clientView(f).adventure?.gold).toBe(0)
})

it('leaves a plain completion question and a short answer to the provider without binding a contract by text', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    await boardOffer(f, 'Дай квест про сердца.')
    const offer = required(clientView(f).social?.questOffer)
    f.player.send({
        type: 'quest_offer_answer',
        offerId: offer.id,
        revision: offer.revision,
        accept: true,
    })
    giveHearts(f.player.actor)
    const question = await questTurn(f, 'Как там мой квест?', {
        personal: true,
    })
    await question.respond('Ты закончил «Сердца для колокола памяти»?')
    const answer = await questTurn(f, 'Да', { personal: true })
    expect(answer.contracts.clarification).toBeUndefined()
    expect(clientView(f).social?.questTurnIn).toBeNull()
    await answer.respond('Уточни, какой заказ хочешь сдать.')
    expect(clientView(f).social?.questTurnIn).toBeNull()
    expect(f.player.actor.inventory).toHaveLength(3)
    expect(clientView(f).adventure?.gold).toBe(0)
})

it('rejects a delayed hand-in when a second player delivered the shared order during the model call', async () => {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    placeForConversation(f, mira)
    const rival = joinScenarioRoom(f.room, 'Второй исполнитель')
    placeForConversation(f, mira, rival)
    giveHearts(f.player.actor)
    giveHearts(rival.actor)
    await bellHandIn(f, 'Сдаю сердца.', 'whisper', rival)
    const confirmationId = required(
        receivedSnapshot(rival.sent).social?.questTurnIn
    ).id
    const pending = await questTurn(f, 'Квест готов.', { personal: true })
    const order = required(
        pending.contracts.availableOrders?.find((entry) => entry.id === questId)
    )
    rival.send({ type: 'quest_turn_in_confirm', confirmationId, accept: true })
    await f.advance()
    expect(receivedSnapshot(rival.sent).adventure?.gold).toBe(40)
    const stale = 'Теперь можешь передать сердца.'
    await pending.respond(stale, {
        type: 'quest_turn_in_request',
        targetId: f.player.actor.id,
        instanceId: order.id,
    })
    expect(clientView(f).social?.questTurnIn).toBeNull()
    expect(
        clientView(f).social?.whisper?.messages.some(
            ({ text }) => text === stale
        ) ?? false
    ).toBe(false)
    expect(f.player.actor.inventory).toHaveLength(3)
    expect(clientView(f).adventure?.gold).toBe(0)
})
