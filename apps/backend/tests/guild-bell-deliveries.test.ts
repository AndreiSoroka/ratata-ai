import type { WorldSnapshot } from '@my-game-ratata/contracts'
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
import { miraId } from './npcAiRuntimeFixture'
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

function clientView(f: ReturnType<typeof setup>): WorldSnapshot {
    return receivedSnapshot(f.player.sent)
}

function collector(f: ReturnType<typeof setup>) {
    const donor = joinScenarioRoom(f.room, 'Собиратель сердец')
    donor.actor.position = { ...f.player.actor.position }
    giveHearts(donor.actor)
    return donor
}

function exchangeHearts(
    f: ReturnType<typeof setup>,
    price = 0,
    donor = collector(f)
): void {
    donor.send({ type: 'exchange_invite', targetId: f.player.actor.id })
    const exchange = required(
        f.room.social.exchanges.snapshot(f.player.actor.id)
    )
    f.player.send({
        type: 'exchange_answer',
        exchangeId: exchange.id,
        accept: true,
    })
    donor.send({
        type: 'exchange_offer',
        exchangeId: exchange.id,
        revision: required(f.room.social.exchanges.snapshot(donor.actor.id))
            .revision,
        gold: 0,
        items: donor.actor.inventory
            .filter((item) => item.itemId === 'slime_heart')
            .map((item) => ({ instanceId: item.instanceId, quantity: 1 })),
    })
    const adventure = f.room.adventureForWorkers()
    if (price > 0) {
        adventure.walletFor(f.player.actor.id).gold = price
        f.player.send({
            type: 'exchange_offer',
            exchangeId: exchange.id,
            revision: required(
                f.room.social.exchanges.snapshot(f.player.actor.id)
            ).revision,
            gold: price,
            items: [],
        })
    }
    const revision = required(
        f.room.social.exchanges.snapshot(donor.actor.id)
    ).revision
    donor.send({ type: 'exchange_accept', exchangeId: exchange.id, revision })
    f.player.send({
        type: 'exchange_accept',
        exchangeId: exchange.id,
        revision,
    })
    expect(adventure.walletFor(donor.actor.id).gold).toBe(price)
    expect(adventure.walletFor(f.player.actor.id).gold).toBe(0)
    expect(donor.actor.inventory).toHaveLength(0)
    expect(f.player.actor.inventory).toHaveLength(3)
}

it('accepts exchanged hearts without a separate Bell contract and refreshes the competing guild delivery', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    f.player.send({ type: 'guild_accept', questId: 'slime_hunt' })
    await f.advance()
    expect(clientView(f).party?.activeJobs).toEqual([])
    await boardOffer(f, 'Хочу взять «Зачистку троп».', 'slime_hunt')
    const hunt = required(clientView(f).social?.questOffer)
    f.player.send({
        type: 'quest_offer_answer',
        offerId: hunt.id,
        revision: hunt.revision,
        accept: true,
    })
    await f.advance()
    expect(clientView(f).party?.activeJobs[0]).toMatchObject({
        id: 'slime_hunt',
        progress: 0,
    })
    await boardOffer(f, 'Я готова взять «Сердца для колокола памяти».')
    const storyOffer = required(clientView(f).social?.questOffer)
    expect(storyOffer.authoredQuestId).toBe(questId)
    f.player.send({
        type: 'quest_offer_answer',
        offerId: storyOffer.id,
        revision: storyOffer.revision,
        accept: false,
    })
    exchangeHearts(f)

    const progress = await questTurn(
        f,
        'Как там заказ «Сердца для колокола памяти»?',
        { personal: true }
    )
    expect(progress.contracts.directDeliveryProgress).toContainEqual({
        orderId: questId,
        items: [{ itemId: 'slime_heart', required: 3, available: 3 }],
    })
    await progress.respond('Все три сердца собраны.')
    expect(clientView(f).social?.whisper?.messages.at(-1)?.text).toBe(
        'Все три сердца собраны.'
    )

    const rival = joinScenarioRoom(f.room, 'Другой доставщик')
    placeForConversation(f, actor(f, miraId), rival)
    giveHearts(rival.actor)
    const ambiguous = await questTurn(f, 'Я готова сдать квест', {
        personal: true,
    })
    expect(ambiguous.contracts.issuerQuests).toMatchObject([
        { id: 'slime_hunt', progress: [3], status: 'ready' },
    ])
    const instanceId = required(
        ambiguous.contracts.issuerQuests?.[0]?.instanceId
    )
    await ambiguous.respond('Приму три сердца за «Зачистку троп».', {
        type: 'quest_turn_in_request',
        targetId: f.player.actor.id,
        instanceId,
    })
    const preview = required(clientView(f).social?.questTurnIn)
    expect(preview).toMatchObject({
        source: 'guild',
        canConfirm: true,
        rewardGold: 30,
    })
    f.player.send({
        type: 'quest_turn_in_confirm',
        confirmationId: preview.id,
        accept: false,
    })
    // The next two players use the next ordinary four-request speech window.
    vi.setSystemTime(Date.now() + 30_001)
    await bellHandIn(f, 'Хочу сдать «Сердца для колокола памяти».')
    await bellHandIn(f, 'Хочу сдать три сердца.', 'chat', rival)
    const first = required(clientView(f).social?.questTurnIn)
    const second = required(receivedSnapshot(rival.sent).social?.questTurnIn)
    expect(first).toMatchObject({
        source: 'story',
        preAcceptance: true,
        rewardGold: 40,
    })
    expect(clientView(f).adventure?.quest.status).toBe('available')
    const confirm = {
        type: 'quest_turn_in_confirm',
        confirmationId: first.id,
        accept: true,
        rewardMode: 'submitter',
    } as const
    rival.send(confirm)
    f.player.send(confirm)
    f.player.send(confirm)
    rival.send({ ...confirm, confirmationId: second.id })
    await f.advance()
    expect(clientView(f).party?.activeJobs[0]).toMatchObject({
        id: 'slime_hunt',
        progress: 0,
    })
    expect(clientView(f).adventure).toMatchObject({
        gold: 40,
        quest: { status: 'completed', kills: 0 },
        cityState: { bellState: 'prepared' },
    })
    expect(f.player.actor.inventory).toHaveLength(0)
    expect(receivedSnapshot(rival.sent).adventure?.gold).toBe(0)
    expect(rival.actor.inventory).toHaveLength(3)
})

it('requires six separate hearts to collect both the guild and Bell payments', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    for (const id of ['slime_hunt', questId]) {
        await boardOffer(
            f,
            id === questId ? 'Беру заказ для Колокола' : 'Беру Зачистку троп',
            id
        )
        const offer = required(clientView(f).social?.questOffer)
        expect(offer.objectives).toEqual([
            {
                kind: 'deliver',
                itemId: 'slime_heart',
                quantity: 3,
                recipientId: miraId,
            },
        ])
        f.player.send({
            type: 'quest_offer_answer',
            offerId: offer.id,
            revision: offer.revision,
            accept: true,
        })
        await f.advance()
    }
    exchangeHearts(f, 5)
    const question = await questTurn(f, 'Я сделал квест', { personal: true })
    const choices = required(question.contracts.issuerQuests).map((job) => {
        expect(job.status).toBe('ready')
        return { id: job.instanceId, revision: job.revision }
    })
    expect(choices).toHaveLength(2)
    await question.respond('Для Колокола или для гильдии?', {
        type: 'quest_clarify',
        targetId: f.player.actor.id,
        choices,
    })
    expect(clientView(f).social?.questTurnIn).toBeNull()
    const answer = await questTurn(f, 'Для гильдии', { personal: true })
    const instanceId = required(clientView(f).party?.activeJobs[0]?.instanceId)
    expect(answer.contracts.clarification?.choices).toContainEqual(
        expect.objectContaining({ id: instanceId })
    )
    await answer.respond('Приму три сердца за «Зачистку троп».', {
        type: 'quest_turn_in_request',
        targetId: f.player.actor.id,
        instanceId,
    })
    const guild = required(clientView(f).social?.questTurnIn)
    expect(guild).toMatchObject({
        source: 'guild',
        canConfirm: true,
        rewardGold: 30,
    })
    const command = {
        type: 'quest_turn_in_confirm',
        confirmationId: guild.id,
        accept: true,
    } as const
    f.player.send(command)
    f.player.send(command)
    await f.advance()
    expect(f.player.actor.inventory).toHaveLength(0)
    expect(clientView(f).adventure).toMatchObject({
        gold: 30,
        quest: { status: 'active' },
    })
    vi.setSystemTime(Date.now() + 30_001)
    await bellHandIn(f, 'Сдаю сердца для Колокола')
    const story = required(clientView(f).social?.questTurnIn)
    expect(story).toMatchObject({
        canConfirm: false,
        missingItems: [{ itemId: 'slime_heart', available: 0, required: 3 }],
    })
    giveHearts(f.player.actor, 2)
    await f.advance()
    expect(clientView(f).social?.questTurnIn).toMatchObject({
        canConfirm: false,
        missingItems: [{ available: 2 }],
    })
    giveHearts(f.player.actor, 1)
    await f.advance()
    expect(clientView(f).social?.questTurnIn).toMatchObject({
        id: story.id,
        canConfirm: true,
    })
    f.player.send(command)
    f.player.send({ ...command, confirmationId: story.id })
    await f.advance()
    expect(f.player.actor.inventory).toHaveLength(0)
    expect(clientView(f).adventure).toMatchObject({
        gold: 70,
        quest: { status: 'completed' },
    })
})

it('accepts a party member’s trade to the leader and rejects a hand-in after dropping one heart', async () => {
    const f = setup(miraId, 'city_coordinator')
    placeForConversation(f, actor(f, miraId))
    const donor = collector(f)
    f.player.send({ type: 'party_invite', targetId: donor.actor.id })
    await f.advance()
    const invitation = required(
        receivedSnapshot(donor.sent).party?.invitations[0]
    )
    donor.send({
        type: 'party_answer',
        invitationId: invitation.id,
        accept: true,
    })
    await f.advance()
    await boardOffer(f, 'Беру «Зачистку троп».', 'slime_hunt')
    const offer = required(clientView(f).social?.questOffer)
    f.player.send({
        type: 'quest_offer_answer',
        offerId: offer.id,
        revision: offer.revision,
        accept: true,
    })
    await f.advance()
    const job = required(clientView(f).party?.activeJobs[0])
    expect(job).toMatchObject({ progress: 0, status: 'active' })
    expect(receivedSnapshot(donor.sent).party?.activeJobs[0]).toMatchObject({
        progress: 0,
    })
    exchangeHearts(f, 0, donor)
    const claim = await questTurn(f, 'Сдаю «Зачистку троп»', { personal: true })
    expect(claim.contracts.issuerQuests?.[0]).toMatchObject({
        status: 'ready',
        progress: [3],
    })
    await claim.respond('Проверим поставку.', {
        type: 'quest_turn_in_request',
        targetId: f.player.actor.id,
        instanceId: job.instanceId,
    })
    const prompt = required(clientView(f).social?.questTurnIn)
    expect(prompt.canConfirm).toBe(true)
    const heart = required(f.player.actor.inventory[0])
    f.player.send({
        type: 'inventory_action',
        action: 'drop',
        itemInstanceId: heart.instanceId,
    })
    f.player.send({
        type: 'quest_turn_in_confirm',
        confirmationId: prompt.id,
        accept: true,
    })
    await f.advance()
    const view = clientView(f)
    expect(view.social?.questTurnIn).toMatchObject({
        canConfirm: false,
        missingItems: [{ itemId: 'slime_heart', available: 2, required: 3 }],
    })
    expect(view.party?.activeJobs[0]).toMatchObject({
        status: 'active',
        progress: 2,
    })
    expect(f.player.actor.inventory).toHaveLength(2)
    expect(view.adventure?.gold).toBe(0)
    expect(receivedSnapshot(donor.sent).adventure?.gold).toBe(0)
})
