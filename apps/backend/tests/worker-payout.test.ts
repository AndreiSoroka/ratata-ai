import type {
    PartyClientMessage,
    QuestRewardMode,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { createItemInstance } from '../src/game/inventory'
import {
    readyWorkerPayouts,
    settleWorkerPayout,
} from '../src/game/workerPayout'
import { required } from './containerTestHelpers'
import { workerConversation } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

function setup(mode: QuestRewardMode = 'party_equal') {
    const f = new WorkerSimulation('miner')
    f.publish()
    const { turns, parties, open } = workerConversation(f)
    const { player, clerk, room } = f
    const context = { room, parties, actors: () => f.characters.values() }
    const id = f.current().id
    const candidates = () => readyWorkerPayouts(context, clerk, f.now)
    const settle = (recipient = player, requestId = id) =>
        settleWorkerPayout(context, clerk, recipient, requestId, f.now)
    const gold = (actor = player) => f.adventure.walletFor(actor.id).gold
    const command = (actor: GameCharacter, message: PartyClientMessage) =>
        parties.handle(actor, message, context.actors(), f.now)
    player.inventory.push(createItemInstance('bone'))
    expect(open(id).accepted).toBe(true)
    const report = required(turns.snapshot(player, f.now))
    expect(report.action).toBe('report')
    expect(candidates()).toEqual([])
    f.enemy.alive = false
    expect(turns.confirm(player, report.id, true, f.now, mode).accepted).toBe(
        true
    )
    expect(player.inventory).toHaveLength(0)
    expect(candidates()).toEqual([])
    expect(settle()).toBe(false)
    expect(gold()).toBe(0)
    const instanceId = required(
        parties.boardActiveJobs(player.id)[0]
    ).instanceId
    f.until(() => f.current().stage === 'ready')
    parties.update(context.actors(), f.now)
    return {
        f,
        clerk,
        player,
        parties,
        turns,
        open,
        id,
        context,
        candidates,
        settle,
        gold,
        command,
        instanceId,
    }
}

it('uses the single live worker claim and invalidates a concurrent manual prompt after payout', () => {
    const {
        f,
        player,
        clerk,
        parties,
        turns,
        open,
        id,
        context,
        candidates,
        settle,
        gold,
        instanceId,
    } = setup()
    expect(f.requests.list()).toEqual([])
    expect(candidates()).toEqual([{ player, requestId: id }])
    expect(open(instanceId).accepted).toBe(true)
    const manual = required(turns.snapshot(player, f.now))
    expect(manual.action).toBe('turn_in')
    expect(settle(player, 'other-request')).toBe(false)
    const other = required(f.characters.get('npc_merchant_1'))
    expect(settleWorkerPayout(context, other, player, id, f.now)).toBe(false)
    expect(settle()).toBe(true)
    expect(candidates()).toEqual([])
    expect(settle()).toBe(false)
    expect(turns.confirm(player, manual.id, true, f.now).accepted).toBe(false)
    expect(turns.snapshot(player, f.now)).toBeNull()
    expect(gold()).toBe(30)
    expect(f.adventure.questFunding.wallet(clerk.locationId)?.gold).toBe(270)
    expect(parties.questHistory(clerk.id, player.id)).toMatchObject([
        {
            instanceId,
            status: 'completed',
            receiptId: instanceId,
            rewardShares: [{ characterId: player.id, gold: 30 }],
        },
    ])
})

it('does not disturb a manual completion which won the race', () => {
    const { f, player, turns, open, instanceId, settle, gold } = setup()
    expect(open(instanceId).accepted).toBe(true)
    const manual = required(turns.snapshot(player, f.now))
    expect(turns.confirm(player, manual.id, true, f.now).accepted).toBe(true)
    expect(settle()).toBe(false)
    expect(gold()).toBe(30)
})

it('requires a current connected recipient and a real meeting with both the worker and the clerk', () => {
    const { f, player, clerk, candidates, settle, gold } = setup()
    player.connected = false
    expect(candidates()).toEqual([])
    expect(settle()).toBe(false)
    player.connected = true
    player.locationId = 'map-0-0'
    expect(candidates()).toEqual([])
    expect(settle()).toBe(false)
    player.locationId = clerk.locationId
    player.position.x += 49
    expect(candidates()).toHaveLength(1)
    expect(settle()).toBe(false)
    player.position.x -= 49
    const original = { ...f.worker.position }
    f.worker.position = { x: clerk.position.x + 100, y: clerk.position.y }
    expect(settle()).toBe(false)
    f.worker.position = original
    expect(gold()).toBe(0)
    expect(settle()).toBe(true)
    expect(gold()).toBe(30)
})

it('rejects death and a new identity before paying', () => {
    const { f, player, candidates, settle, gold } = setup()
    player.applyDamage(player.hp, f.now)
    expect(candidates()).toEqual([])
    expect(settle()).toBe(false)
    expect(gold()).toBe(0)
    expect(f.current().stage).toBe('ready')
    const namesake = new GameCharacter({
        id: 'other-hero',
        nickname: player.nickname,
        archetype: 'human',
        controllerKind: 'network_player',
        faction: 'peaceful',
        locationId: player.locationId,
        spawnPosition: { ...player.position },
    })
    f.characters.set(namesake.id, namesake)
    expect(candidates()).toEqual([])
    expect(settle(namesake)).toBe(false)
    expect(gold(namesake)).toBe(0)
})

it('preserves accepted proof and requires a fresh inspection if danger returned', () => {
    const { f, player, open, instanceId, turns, settle, gold } = setup()
    f.enemy.alive = true
    expect(settle()).toBe(false)
    expect(f.current()).toMatchObject({ stage: 'waiting', proofAccepted: true })
    expect(gold()).toBe(0)
    expect(settle()).toBe(false)
    expect(open(instanceId).accepted).toBe(true)
    expect(turns.snapshot(player, f.now)).toMatchObject({
        action: 'report',
        objectives: [],
        canConfirm: true,
    })
})

it('keeps the reservation available for retry on atomic payout failure', () => {
    const { f, player, clerk, settle, gold } = setup()
    const wallet = f.adventure.walletFor(player.id)
    wallet.gold = Number.MAX_SAFE_INTEGER
    expect(settle()).toBe(false)
    expect(f.current().stage).toBe('ready')
    expect(f.adventure.questFunding.wallet(clerk.locationId)?.gold).toBe(300)
    expect(gold()).toBe(Number.MAX_SAFE_INTEGER)
    wallet.gold = 0
    expect(settle()).toBe(true)
    expect(gold()).toBe(30)
})

it.each(['party_equal', 'submitter'] as const)(
    'pays through the current leader with the agreed %s split',
    (mode) => {
        const { f, player, parties, command, candidates, settle, gold, id } =
            setup(mode)
        const friend = new GameCharacter({
            id: 'friend',
            nickname: 'Соратник',
            archetype: 'human',
            controllerKind: 'network_player',
            faction: 'peaceful',
            locationId: player.locationId,
            spawnPosition: { ...player.position },
        })
        f.characters.set(friend.id, friend)
        command(player, { type: 'party_invite', targetId: friend.id })
        command(friend, {
            type: 'party_answer',
            invitationId: required(parties.snapshot(friend.id).invitations[0])
                .id,
            accept: true,
        })
        expect(candidates()).toEqual([{ player, requestId: id }])
        command(player, {
            type: 'party_transfer_leadership',
            partyId: required(parties.snapshot(player.id).partyId),
            targetId: friend.id,
        })
        expect(candidates()).toEqual([{ player: friend, requestId: id }])
        expect(settle(player)).toBe(false)
        player.locationId = 'map-1-2'
        expect(settle(friend)).toBe(true)
        expect(gold(friend)).toBe(mode === 'submitter' ? 30 : 15)
        expect(gold(player)).toBe(mode === 'submitter' ? 0 : 15)
        expect(settle(friend)).toBe(false)
    }
)
