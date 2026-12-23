import type { QuestRewardRequest } from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import {
    createAdventureState,
    type PlayerAdventure,
} from '../src/game/adventureState'
import { createAdventureWalletActions } from '../src/game/adventureWallet'
import { createItemInstance } from '../src/game/inventory'
import { planQuestReward } from '../src/game/questRewards'
import { giveHearts } from './cityBellFixture'
import { npcQuestFixture } from './npcQuestFixture'

const request: QuestRewardRequest = {
    receiptId: 'contract:one',
    totalGold: 40,
    mode: 'party_equal',
    submitterId: 'z-submitter',
    memberIds: ['b', 'a', 'z-submitter', 'a'],
}

it('keeps a disconnected member’s seat without a gold share or a second payout after return', () => {
    const { parties, player, friend, characters, adventure } = npcQuestFixture()
    parties.handle(
        player,
        { type: 'party_invite', targetId: friend.id },
        characters.values(),
        1
    )
    const invitationId = parties.snapshot(friend.id).invitations[0]?.id
    if (invitationId === undefined) {
        throw new Error('Missing invitation')
    }
    parties.handle(
        friend,
        { type: 'party_answer', invitationId, accept: true },
        characters.values(),
        2
    )
    giveHearts(player)
    parties.handle(
        player,
        {
            type: 'guild_accept',
            questId: 'slime_hunt',
            rewardMode: 'party_equal',
        },
        characters.values(),
        3
    )
    const job = parties.snapshot(player.id).activeJobs[0]
    if (job === undefined) {
        throw new Error('Missing guild delivery')
    }
    const submit = {
        type: 'guild_turn_in',
        instanceId: job.instanceId,
    } as const
    friend.connected = false
    parties.disconnect(friend.id, 1000)
    parties.handle(player, submit, characters.values(), 4)
    expect(parties.sameParty(player.id, friend.id)).toBe(true)
    expect(parties.rewardMembers(player.id)).toEqual([player.id])
    expect(adventure.walletFor(player.id).gold).toBe(job.rewardGold)
    expect(adventure.walletFor(friend.id).gold).toBe(0)
    friend.connected = true
    parties.reconnected(friend.id)
    expect(parties.rewardMembers(player.id)).toEqual([player.id, friend.id])
    parties.handle(player, submit, characters.values(), 5)
    expect(adventure.walletFor(player.id).gold).toBe(job.rewardGold)
    expect(adventure.walletFor(friend.id).gold).toBe(0)
})

describe('one fixed quest budget', () => {
    it('gives the first remainder coin to the submitter and the rest to stable IDs', () => {
        expect(planQuestReward(request)).toEqual([
            { characterId: 'z-submitter', gold: 14 },
            { characterId: 'a', gold: 13 },
            { characterId: 'b', gold: 13 },
        ])
        expect(
            planQuestReward({
                ...request,
                totalGold: 2,
                memberIds: ['c', 'b', 'a'],
            })
        ).toEqual([
            { characterId: 'z-submitter', gold: 1 },
            { characterId: 'a', gold: 1 },
            { characterId: 'b', gold: 0 },
            { characterId: 'c', gold: 0 },
        ])
    })

    it('pays only the submitter in submitter mode and all gold when solo', () => {
        expect(planQuestReward({ ...request, mode: 'submitter' })).toEqual([
            { characterId: 'z-submitter', gold: 40 },
        ])
        expect(planQuestReward({ ...request, memberIds: [] })).toEqual([
            { characterId: 'z-submitter', gold: 40 },
        ])
    })

    it('rejects invalid amounts without creating wallets', () => {
        const states = new Map<string, PlayerAdventure>()
        const wallet = createAdventureWalletActions(states)
        for (const totalGold of [
            -1,
            0,
            0.5,
            Infinity,
            Number.MAX_SAFE_INTEGER + 1,
        ]) {
            expect(
                wallet.grantQuestGoldOnce({ ...request, totalGold }).ok
            ).toBe(false)
        }
        expect(states.size).toBe(0)
    })
})

it('commits guild trophies and every share together, preserving newly obtained trophies on replay', () => {
    const blocked = createAdventureState()
    blocked.gold = Number.MAX_SAFE_INTEGER
    const states = new Map([['b', blocked]])
    const wallet = createAdventureWalletActions(states)
    const first = createItemInstance('bone')
    const second = createItemInstance('bone')
    const bag = [first, second]
    const submit = () =>
        wallet.grantQuestGoldOnce(request, {
            trophies: {
                from: bag,
                items: [first, second].map(({ instanceId }) => ({
                    instanceId,
                    quantity: 1,
                })),
            },
        })
    expect(submit().ok).toBe(false)
    expect(bag).toEqual([first, second])
    expect(states.size).toBe(1)
    blocked.gold = 0
    bag.pop()
    expect(submit().ok).toBe(false)
    expect(bag).toEqual([first])
    expect(states.size).toBe(1)
    bag.push(second)
    const paid = submit()
    expect(paid).toMatchObject({ ok: true, alreadyPaid: false })
    expect(bag).toHaveLength(0)
    const newBone = createItemInstance('bone')
    bag.push(newBone)
    const replay = wallet.grantQuestGoldOnce(request, {
        trophies: {
            from: bag,
            items: [{ instanceId: newBone.instanceId, quantity: 1 }],
        },
    })
    expect(replay).toEqual({ ...paid, alreadyPaid: true })
    expect(bag).toEqual([newBone])
    expect(
        [...states.values()].reduce((sum, state) => sum + state.gold, 0)
    ).toBe(40)
})

describe('atomic quest payments and receipts', () => {
    it('preflights all balances, then can retry the same unspent receipt', () => {
        const blocked = createAdventureState()
        blocked.gold = Number.MAX_SAFE_INTEGER
        blocked.lastQuestRewardReceiptId = 'contract:previous'
        const states = new Map([['b', blocked]])
        const wallet = createAdventureWalletActions(states)
        expect(wallet.grantQuestGoldOnce(request).ok).toBe(false)
        expect(states.size).toBe(1)
        expect(blocked.gold).toBe(Number.MAX_SAFE_INTEGER)
        expect(blocked.rewardKeys.size).toBe(0)
        expect(blocked.lastQuestRewardReceiptId).toBe('contract:previous')
        blocked.gold = 0
        expect(wallet.grantQuestGoldOnce(request)).toMatchObject({
            ok: true,
            alreadyPaid: false,
        })
        expect(
            [...states.values()].reduce((total, state) => total + state.gold, 0)
        ).toBe(40)
        expect(blocked.lastQuestRewardReceiptId).toBe(request.receiptId)
    })

    it('keeps the first payout frozen across repeats and roster changes', () => {
        const states = new Map<string, PlayerAdventure>()
        const wallet = createAdventureWalletActions(states)
        const first = wallet.grantQuestGoldOnce(request)
        const repeat = wallet.grantQuestGoldOnce({
            ...request,
            memberIds: ['late'],
        })
        expect(repeat).toEqual({ ...first, alreadyPaid: true })
        expect(states.has('late')).toBe(false)
        expect(
            [...states.values()].reduce((total, state) => total + state.gold, 0)
        ).toBe(40)
        expect(
            wallet.grantQuestGoldOnce({ ...request, mode: 'submitter' }).ok
        ).toBe(false)
        const share = first.shares[0]
        if (share !== undefined) {
            share.gold = 999
        }
        expect(wallet.grantQuestGoldOnce(request).shares[0]?.gold).toBe(14)
    })

    it('does not let a share in another identity’s story consume your own story receipt', () => {
        const states = new Map<string, PlayerAdventure>()
        const wallet = createAdventureWalletActions(states)
        wallet.grantQuestGoldOnce({
            ...request,
            receiptId: 'story:one:bell',
            submitterId: 'one',
            memberIds: ['two'],
        })
        wallet.grantQuestGoldOnce({
            ...request,
            receiptId: 'story:two:bell',
            submitterId: 'two',
            memberIds: ['one'],
        })
        expect(states.get('one')?.gold).toBe(40)
        expect(states.get('two')?.gold).toBe(40)
        expect(states.get('one')?.lastQuestRewardReceiptId).toBe(
            'story:two:bell'
        )
        expect(states.get('two')?.lastQuestRewardReceiptId).toBe(
            'story:two:bell'
        )
        expect(
            wallet.grantQuestGoldOnce({
                ...request,
                receiptId: 'story:one:bell',
                submitterId: 'one',
                memberIds: ['two'],
            })
        ).toMatchObject({ ok: true, alreadyPaid: true })
        expect(states.get('one')?.lastQuestRewardReceiptId).toBe(
            'story:two:bell'
        )
    })

    it('records the reward cue only for the submitter and paid party members', () => {
        const states = new Map<string, PlayerAdventure>()
        const wallet = createAdventureWalletActions(states)
        wallet.grantQuestGoldOnce({ ...request, totalGold: 2 })
        expect(states.get('z-submitter')?.lastQuestRewardReceiptId).toBe(
            request.receiptId
        )
        expect(states.get('a')?.lastQuestRewardReceiptId).toBe(
            request.receiptId
        )
        expect(states.get('b')?.lastQuestRewardReceiptId).toBeUndefined()
    })
})
