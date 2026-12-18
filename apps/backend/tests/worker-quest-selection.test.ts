import assert from 'node:assert/strict'

import { expect, it } from 'vitest'

import { parseNpcQuestDecision } from '../src/game/npcQuestCommands'
import { questId } from './cityBellAiFixture'
import { workerConversation } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

function fixture(silentBell = false) {
    const simulation = new WorkerSimulation('farmer', {
        workerIdentity: { id: 'npc_farmer_1', nickname: 'Фермер Агафья' },
    })
    if (silentBell) {
        simulation.adventure.initializeCities({
            seed: 'quest-selection',
            initialBellState: 'silent',
        })
    }
    simulation.publish()
    const { player, clerk, now } = simulation
    const conversation = workerConversation(simulation)
    const { turns, quests } = conversation
    const question = {
        type: 'quest_clarify' as const,
        targetId: player.id,
        choices: [{ id: simulation.current().id, revision: 1 }],
    }
    return {
        simulation,
        ...conversation,
        question,
        offer: () => quests.snapshot(player.id, now).questOffer,
        clarify: (at: number) =>
            turns.dialogue.delivered(clerk, player.id, question, at),
        context: (at: number) =>
            turns.dialogue.clarification(clerk.id, player.id, at),
    }
}

it('opens an exact worker offer only for this clerk and waits for acceptance', () => {
    const f = fixture()
    const { clerk, now, player } = f.simulation
    const request = f.simulation.current()
    expect(f.decide(f.question).accepted).toBe(true)
    f.clarify(now)
    expect(f.context(now)?.choices).toEqual(f.question.choices)
    expect(f.offer()).toBeNull()
    const other = f.simulation.characters.get('npc_merchant_1')
    assert(other !== undefined)
    expect(f.offerOrder(request.id, 1, other).accepted).toBe(false)
    expect(f.offerOrder(request.id, 2).accepted).toBe(false)
    expect(f.offer()).toBeNull()
    expect(f.offerOrder(request.id).accepted).toBe(true)
    const offer = f.offer()
    assert(offer != null)
    expect(offer).toMatchObject({
        issuerId: clerk.id,
        workerRequestId: request.id,
    })
    expect(f.offerOrder(request.id).accepted).toBe(true)
    expect(f.offer()).toEqual(offer)
    expect(f.simulation.requests.list()).toContainEqual(request)
    expect(f.parties.boardActiveJobs(player.id)).toEqual([])
    const result = f.quests.handle(
        player,
        {
            type: 'quest_offer_answer',
            offerId: offer.id,
            revision: offer.revision,
            accept: true,
        },
        now
    )
    expect(result.accepted).toBe(true)
    expect(f.parties.boardActiveJobs(player.id)[0]?.workRequest?.id).toBe(
        request.id
    )
    expect(f.simulation.requests.list()).toHaveLength(0)
    expect(f.context(now)).toBeUndefined()
})

it('expires clarification exactly 30 seconds from delivery and clears it after contact loss', () => {
    const f = fixture()
    const { now, player } = f.simulation
    expect(f.decide(f.question).accepted).toBe(true)
    expect(f.context(now)).toBeUndefined()
    const delivered = now + 800
    f.clarify(delivered)
    expect(f.context(delivered + 29_999)).toEqual({
        choices: f.question.choices,
        expiresAt: delivered + 30_000,
    })
    expect(f.context(delivered + 30_000)).toBeUndefined()
    f.clarify(delivered + 31_000)
    player.connected = false
    f.turns.update(delivered + 31_001)
    player.connected = true
    expect(f.context(delivered + 31_002)).toBeUndefined()
    expect(f.offer()).toBeNull()
})

it('does not substitute another order after the chosen worker request has been claimed', () => {
    const f = fixture()
    const { now, requests, characters, player } = f.simulation
    const request = f.simulation.current()
    f.clarify(now)
    expect(f.offerOrder(request.id).accepted).toBe(true)
    expect(f.open(request.id).accepted).toBe(true)
    const prompt = f.turns.snapshot(player, now)
    assert(prompt !== null)
    expect(
        requests.accept(
            request.id,
            'party:rival',
            new Set(['rival']),
            characters,
            now
        )
    ).toBeNull()
    expect(f.context(now)).toBeUndefined()
    expect(f.offerOrder(request.id).accepted).toBe(false)
    expect(f.offer()).toBeNull()
    expect(f.turns.confirm(player, prompt.id, true, now).accepted).toBe(false)
    expect(f.turns.snapshot(player, now)).toBeNull()
})

it('replaces only the current unaccepted offer and validates the replacement revision', () => {
    const f = fixture(true)
    const { player } = f.simulation
    const workerId = f.simulation.current().id
    expect(f.offerOrder(workerId).accepted).toBe(true)
    const offer = f.offer()
    assert(offer != null)
    expect(f.offerOrder(questId).accepted).toBe(false)
    const replace = (revision: number) =>
        f.decide({
            type: 'quest_board_offer',
            targetId: player.id,
            orderId: questId,
            revision: 1,
            replaceOffer: { offerId: offer.id, revision },
        })
    expect(replace(offer.revision + 1).accepted).toBe(false)
    expect(f.offer()).toEqual(offer)
    expect(replace(offer.revision).accepted).toBe(true)
    expect(f.offer()?.authoredQuestId).toBe(questId)
    expect(replace(offer.revision).accepted).toBe(false)
})

it('keeps a newer hand-in window when an earlier model reply arrives', () => {
    const f = fixture(true)
    const { clerk, now, player } = f.simulation
    const workerOrder = f.simulation.current().id
    expect(f.open(workerOrder, clerk, now - 1).accepted).toBe(true)
    expect(f.open(questId).accepted).toBe(true)
    const newer = f.turns.snapshot(player, now)
    expect(newer).toMatchObject({ source: 'story' })
    expect(f.open(workerOrder, clerk, now - 1).accepted).toBe(false)
    expect(f.turns.snapshot(player, now)).toEqual(newer)
})

it('accepts only typed, bounded references without invented terms', () => {
    const offer = {
        type: 'quest_board_offer',
        targetId: 'hero',
        orderId: 'job',
        revision: 1,
    }
    const choice = { id: 'job', revision: 1 }
    const question = {
        type: 'quest_clarify',
        targetId: 'hero',
        choices: [choice],
    }
    expect(parseNpcQuestDecision(offer)).toEqual(offer)
    expect(parseNpcQuestDecision(question)).toEqual(question)
    for (const invalid of [
        { ...offer, revision: 0 },
        { ...offer, revision: 1.5 },
        { ...offer, rewardGold: 100 },
        { ...offer, orderId: '' },
        { ...offer, replaceOffer: { offerId: 'other', revision: 0 } },
        { ...question, choices: [] },
        { ...question, choices: [choice, choice] },
        { ...question, choices: [{ id: 'job', revision: 0 }] },
        { ...question, choices: [{ ...choice, title: 'fake' }] },
    ]) {
        expect(parseNpcQuestDecision(invalid)).toBeUndefined()
    }
})
