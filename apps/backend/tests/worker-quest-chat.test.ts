import { expect, it } from 'vitest'

import type { ExchangeService } from '../src/game/exchange'
import { createItemInstance } from '../src/game/inventory'
import type { NpcQuestService } from '../src/game/npcQuests'
import type { PartyService } from '../src/game/parties'
import { questId } from './cityBellAiFixture'
import { workerConversation } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

it('resolves a farmer clarification among active orders for the same issuer', () => {
    const f = new WorkerSimulation('farmer')
    f.adventure.initializeCities({
        seed: 'worker-dialogue',
        initialBellState: 'silent',
    })
    f.publish()
    const { parties, quests, turns, open, offerOrder, decide } =
        workerConversation(f)
    const active = required(acceptWorkerOffer(f, parties, quests))
    expect(offerOrder(questId).accepted).toBe(true)
    const story = required(quests.snapshot(f.player.id, f.now).questOffer)
    expect(
        quests.handle(
            f.player,
            {
                type: 'quest_offer_answer',
                offerId: story.id,
                revision: story.revision,
                accept: true,
            },
            f.now
        ).accepted
    ).toBe(true)

    const question = {
        type: 'quest_clarify',
        targetId: f.player.id,
        choices: [
            { id: active.instanceId, revision: 1 },
            { id: 'story:' + f.player.id + ':' + questId, revision: 1 },
        ],
    } as const
    const clarification = { ...question, choices: [...question.choices] }
    expect(decide(clarification).accepted).toBe(true)
    const context = (issuerId: string, playerId = f.player.id) =>
        turns.dialogue.clarification(issuerId, playerId, f.now)
    expect(context(f.clerk.id)).toBeUndefined()
    expect(turns.snapshot(f.player, f.now)).toBeNull()
    turns.dialogue.delivered(f.clerk, f.player.id, clarification, f.now)
    expect(context(f.clerk.id)?.choices).toEqual(clarification.choices)
    const merchant = required(f.characters.get('npc_merchant_1'))
    expect(context(merchant.id)).toBeUndefined()
    expect(context(f.clerk.id, merchant.id)).toBeUndefined()
    expect(open(active.instanceId, merchant).accepted).toBe(false)
    f.player.inventory.push(createItemInstance('bone'))
    expect(open(active.instanceId).accepted).toBe(true)
    expect(turns.snapshot(f.player, f.now)).toMatchObject({
        instanceId: active.instanceId,
        action: 'report',
    })
})

it('uses the single accepted worker order when asked to turn in alongside board deliveries', () => {
    const f = new WorkerSimulation('farmer')
    f.adventure.initializeCities({
        seed: 'worker-dialogue',
        initialBellState: 'silent',
    })
    f.publish()
    const { parties, quests, turns, open } = workerConversation(f)
    const active = required(acceptWorkerOffer(f, parties, quests))
    expect(
        quests.decide(
            f.clerk,
            {
                type: 'quest_board_publish',
                draft: {
                    title: 'Хворост для городского склада',
                    description: 'Принеси хворост распорядителю.',
                    funding: 'city',
                    rewardGold: 10,
                    rewardItems: [],
                    objectives: [
                        {
                            kind: 'deliver',
                            itemId: 'brushwood',
                            quantity: 1,
                            recipientId: f.clerk.id,
                        },
                    ],
                },
            },
            f.now,
            { cityReviewIntervalMs: 60_000 }
        ).accepted
    ).toBe(true)
    expect(
        turns.catalog
            .available(f.player, f.now)
            .filter((order) =>
                turns.catalog.directPreviewable(f.player, order, f.now)
            )
    ).toHaveLength(2)

    expect(open(active.instanceId).accepted).toBe(true)
    expect(turns.snapshot(f.player, f.now)).toMatchObject({
        instanceId: active.instanceId,
        action: 'report',
    })
})

it.each(['ru', 'en'] as const)(
    'uses the active farmer contract in %s, cancelling the pending exchange before proof',
    (locale) => {
        const f = new WorkerSimulation('farmer')
        f.prepareFarm('bare')
        f.worker.inventory.push(createItemInstance('wheat_seed'))
        f.publish()
        const { exchanges, parties, quests, turns, open } = workerConversation(
            f,
            locale
        )
        const active = required(acceptWorkerOffer(f, parties, quests))
        const handIn = () => open(active.instanceId).accepted
        expect(handIn()).toBe(true)
        const blocked = required(turns.snapshot(f.player, f.now))
        expect(blocked).toMatchObject({
            instanceId: active.instanceId,
            action: 'report',
            canConfirm: false,
            missingItems: [{ itemId: 'bone', required: 1, available: 0 }],
        })
        expect(turns.confirm(f.player, blocked.id, false, f.now).accepted).toBe(
            true
        )
        expect(turns.snapshot(f.player, f.now)).toBeNull()

        const bone = createItemInstance('bone')
        f.player.inventory.push(bone)
        const exchange = offerBone(f, exchanges, bone.instanceId)
        expect(exchanges.snapshot(f.player.id)?.own.accepted).toBe(true)
        expect(exchanges.snapshot(f.player.id)?.other.accepted).toBe(false)
        expect(f.player.inventory).toContain(bone)
        expect(handIn()).toBe(true)
        const prompt = turns.snapshot(f.player, f.now)
        expect(prompt).toMatchObject({
            instanceId: active.instanceId,
            action: 'report',
            canConfirm: true,
            objectives: [{ kind: 'deliver', itemId: 'bone', quantity: 1 }],
        })
        expect(exchanges.snapshot(f.player.id)).toMatchObject({
            id: exchange.id,
            status: 'cancelled',
        })
        expect(f.player.inventory).toContain(bone)
        expect(f.current()).toMatchObject({
            stage: 'waiting',
            proofAccepted: false,
        })
        expect(handIn()).toBe(true)
        expect(turns.snapshot(f.player, f.now)?.id).toBe(prompt?.id)

        f.enemy.alive = false
        expect(
            turns.confirm(f.player, required(prompt).id, true, f.now).accepted
        ).toBe(true)
        expect(
            turns.confirm(f.player, required(prompt).id, true, f.now).accepted
        ).toBe(true)
        expect(f.player.inventory).toHaveLength(0)
        expect(f.current()).toMatchObject({
            stage: 'outbound',
            proofAccepted: true,
        })
        expect(handIn()).toBe(false)
        expect(turns.snapshot(f.player, f.now)).toBeNull()
        expect(f.current().proofAccepted).toBe(true)

        f.until(() => f.current().stage === 'ready')
        parties.update(f.characters.values(), f.now)
        expect(handIn()).toBe(true)
        const payout = turns.snapshot(f.player, f.now)
        expect(payout).toMatchObject({
            instanceId: active.instanceId,
            action: 'turn_in',
            objectives: [],
        })
        expect(f.adventure.walletFor(f.player.id).gold).toBe(0)
        expect(
            turns.confirm(f.player, required(payout).id, true, f.now).accepted
        ).toBe(true)
        expect(
            turns.confirm(f.player, required(payout).id, true, f.now).accepted
        ).toBe(true)
        expect(f.current().stage).toBe('completed')
        expect(f.adventure.walletFor(f.player.id).gold).toBe(30)
    }
)

it('previews a board report without claiming the request before a valid confirmation', () => {
    const f = new WorkerSimulation('farmer')
    f.publish()
    const { parties, turns, open } = workerConversation(f)
    const order = required(
        turns.catalog
            .available(f.player, f.now)
            .find(({ entry }) => entry.id === f.current().id)
    )
    expect(open(order.entry.id).accepted).toBe(true)
    const blocked = required(turns.snapshot(f.player, f.now))
    expect(blocked).toMatchObject({
        preAcceptance: true,
        action: 'report',
        canConfirm: false,
        missingItems: [{ itemId: 'bone', required: 1, available: 0 }],
    })
    expect(turns.confirm(f.player, blocked.id, true, f.now).accepted).toBe(
        false
    )
    expect(parties.boardActiveJobs(f.player.id)).toEqual([])
    expect(f.current()).toMatchObject({
        stage: 'waiting',
        proofAccepted: false,
    })

    f.player.inventory.push(createItemInstance('bone'))
    f.enemy.alive = false
    const ready = required(turns.snapshot(f.player, f.now))
    expect(ready.canConfirm).toBe(true)
    expect(turns.confirm(f.player, ready.id, true, f.now).accepted).toBe(true)
    expect(f.current()).toMatchObject({
        stage: 'outbound',
        proofAccepted: true,
    })
    expect(f.player.inventory).toHaveLength(0)
    expect(f.adventure.walletFor(f.player.id).gold).toBe(0)
})

it('recognizes a completed same-pair trophy transfer and keeps the report waiting', () => {
    const f = new WorkerSimulation('farmer')
    f.publish()
    const { exchanges, parties, quests, turns, open } = workerConversation(f)
    const active = required(acceptWorkerOffer(f, parties, quests))
    const bone = createItemInstance('bone')
    f.player.inventory.push(bone)
    const offered = offerBone(f, exchanges, bone.instanceId)
    const accept = {
        type: 'exchange_accept',
        exchangeId: offered.id,
        revision: offered.revision,
    } as const
    expect(exchanges.handle(f.clerk, accept, f.now).accepted).toBe(true)
    expect(exchanges.snapshot(f.player.id)).toMatchObject({
        status: 'completed',
    })
    expect(
        f.clerk.inventory.some((item) => item.instanceId === bone.instanceId)
    ).toBe(true)
    expect(f.player.inventory).toHaveLength(0)
    expect(
        exchanges.handle(
            f.player,
            { type: 'exchange_invite', targetId: 'npc_merchant_1' },
            f.now
        ).accepted
    ).toBe(true)
    expect(exchanges.snapshot(f.player.id)?.status).toBe('invited')

    expect(open(active.instanceId).accepted).toBe(true)
    expect(turns.snapshot(f.player, f.now)).toMatchObject({
        action: 'report',
        canConfirm: false,
        missingItems: [{ itemId: 'bone', required: 1, available: 0 }],
    })
    expect(f.current()).toMatchObject({
        stage: 'waiting',
        proofAccepted: false,
    })
    expect(f.adventure.walletFor(f.player.id).gold).toBe(0)
    expect(
        exchanges.recentlyTransferred(
            f.player.id,
            f.clerk.id,
            'bone',
            f.now + 599_999
        )
    ).toBe(true)
    expect(
        exchanges.recentlyTransferred(
            f.player.id,
            f.clerk.id,
            'bone',
            f.now + 600_000
        )
    ).toBe(false)
    expect(
        exchanges.recentlyTransferred(f.player.id, f.worker.id, 'bone', f.now)
    ).toBe(false)
    expect(
        exchanges.recentlyTransferred(f.worker.id, f.clerk.id, 'bone', f.now)
    ).toBe(false)
    expect(
        exchanges.recentlyTransferred(
            f.player.id,
            f.clerk.id,
            'slime_heart',
            f.now
        )
    ).toBe(false)
})

function acceptWorkerOffer(
    f: WorkerSimulation,
    parties: PartyService,
    quests: NpcQuestService
) {
    expect(
        quests.workerPropose(f.clerk, f.player.id, f.current().id, f.now)
            .accepted
    ).toBe(true)
    const offer = quests.snapshot(f.player.id, f.now).questOffer
    expect(offer).toBeDefined()
    expect(
        quests.handle(
            f.player,
            {
                type: 'quest_offer_answer',
                offerId: required(offer).id,
                revision: required(offer).revision,
                accept: true,
            },
            f.now
        ).accepted
    ).toBe(true)
    return parties.boardActiveJobs(f.player.id)[0]
}

function offerBone(
    f: WorkerSimulation,
    exchanges: ExchangeService,
    instanceId: string
) {
    expect(
        exchanges.handle(
            f.player,
            { type: 'exchange_invite', targetId: f.clerk.id },
            f.now
        ).accepted
    ).toBe(true)
    const exchange = required(exchanges.snapshot(f.player.id))
    expect(
        exchanges.handle(
            f.clerk,
            { type: 'exchange_answer', exchangeId: exchange.id, accept: true },
            f.now
        ).accepted
    ).toBe(true)
    expect(
        exchanges.handle(
            f.player,
            {
                type: 'exchange_offer',
                exchangeId: exchange.id,
                revision: exchange.revision,
                gold: 0,
                items: [{ instanceId, quantity: 1 }],
            },
            f.now
        ).accepted
    ).toBe(true)
    const offered = required(exchanges.snapshot(f.player.id))
    expect(
        exchanges.handle(
            f.player,
            {
                type: 'exchange_accept',
                exchangeId: offered.id,
                revision: offered.revision,
            },
            f.now
        ).accepted
    ).toBe(true)
    return offered
}

function required<T>(value: T | undefined | null): T {
    if (value == null) {
        throw new Error(
            'Expected a server-issued offer, exchange or confirmation'
        )
    }
    return value
}
