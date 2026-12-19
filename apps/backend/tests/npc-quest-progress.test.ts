import { expect, it } from 'vitest'

import { addInventoryItem, createItemInstance } from '../src/game/inventory'
import { parseQuestDraft } from '../src/game/npcQuestValidation'
import { giveHearts } from './cityBellFixture'
import { npcQuestFixture } from './npcQuestFixture'

it('records information only after acceptance and makes repeated turn-in idempotent', () => {
    const f = npcQuestFixture()
    f.service.inspect(f.player.id, f.merchant.id, 'before')
    const id = f.accept()
    expect(f.service.snapshot(f.player.id, 20).quests?.[0]?.progress).toEqual([
        0,
    ])
    f.service.inspect(f.player.id, f.merchant.id, 'inspect:1')
    f.service.update(25)
    expect(f.service.snapshot(f.player.id, 25).quests?.[0]?.status).toBe(
        'ready'
    )
    expect(f.turnIn(id).accepted).toBe(true)
    expect(f.adventure.walletFor(f.player.id).gold).toBe(10)
    expect(f.turnIn(id).accepted).toBe(true)
    expect(f.adventure.walletFor(f.player.id).gold).toBe(10)
    expect(f.service.snapshot(f.player.id, 30).quests).toEqual([])
    expect(f.service.conversation(f.issuer.id, f.player.id)[0]?.receiptId).toBe(
        id
    )
})

it('rejects paid visits without a useful action but keeps unpaid movement objectives', () => {
    const f = npcQuestFixture()
    expect(
        f.service.propose(
            f.issuer,
            f.player.id,
            f.draft({
                objectives: [
                    { kind: 'visit', locationId: f.player.locationId },
                ],
            }),
            9
        ).accepted
    ).toBe(false)
    f.accept(
        f.draft({
            objectives: [{ kind: 'visit', locationId: f.player.locationId }],
            rewardGold: 0,
        })
    )
    f.service.update(21)
    expect(f.service.snapshot(f.player.id, 21).quests?.[0]?.progress).toEqual([
        0,
    ])
    f.player.position = { x: 81, y: 80 }
    f.service.update(22)
    expect(f.service.snapshot(f.player.id, 22).quests?.[0]?.progress).toEqual([
        1,
    ])
})

it('rejects hostile kill counters in an untrusted quest draft', () => {
    const f = npcQuestFixture()
    expect(
        parseQuestDraft({
            ...f.draft(),
            objectives: [
                {
                    kind: 'defeat',
                    archetype: 'slime',
                    quantity: 2,
                    locationId: 'map-2-1',
                },
            ],
        })
    ).toBeUndefined()
})

it('counts previously collected trophies only once across a draft and consumes them once', () => {
    const f = npcQuestFixture()
    giveHearts(f.player, 2)
    const delivery = {
        kind: 'deliver',
        itemId: 'slime_heart',
        quantity: 2,
        recipientId: f.issuer.id,
    } as const
    const id = f.accept(
        f.draft({ objectives: [delivery, { ...delivery, quantity: 1 }] })
    )
    const status = () => {
        f.service.update(26)
        return f.service.snapshot(f.player.id, 26).quests?.[0]
    }
    expect(status()).toMatchObject({ progress: [2, 0], status: 'active' })
    expect(f.turnIn(id).accepted).toBe(false)
    expect(f.player.inventory).toHaveLength(2)
    giveHearts(f.player, 1)
    expect(status()).toMatchObject({ progress: [2, 1], status: 'ready' })
    expect(f.turnIn(id).accepted).toBe(true)
    expect(f.turnIn(id).accepted).toBe(true)
    expect(f.player.inventory).toHaveLength(0)
    expect(f.issuer.inventory).toHaveLength(3)
    expect(f.adventure.walletFor(f.player.id).gold).toBe(10)
})

it.each([
    { other: 'fresher', harvestedAt: 20, status: 'ready' },
    { other: 'older', harvestedAt: 0, status: 'reward_missing' },
])(
    'checks the promised apple for a trophy delivery after adding $other apples',
    ({ harvestedAt, status }) => {
        const f = npcQuestFixture(() => 30)
        const apple = createItemInstance('food', 1, 10)
        const promisedExpiry = apple.expiresAt
        f.issuer.inventory = [apple]
        giveHearts(f.player, 3)
        const id = f.accept(
            f.draft({
                objectives: [
                    {
                        kind: 'deliver',
                        itemId: 'slime_heart',
                        quantity: 3,
                        recipientId: f.issuer.id,
                    },
                ],
                rewardItems: [{ instanceId: apple.instanceId, quantity: 1 }],
            })
        )
        expect(
            addInventoryItem(
                f.issuer.inventory,
                createItemInstance('food', 2, harvestedAt)
            )
        ).toBe(true)
        expect(f.issuer.inventory).toHaveLength(1)
        f.service.update(25)
        expect(f.service.snapshot(f.player.id, 25).quests?.[0]?.status).toBe(
            status
        )
        if (status === 'reward_missing') {
            expect(f.turnIn(id).accepted).toBe(false)
            expect(f.player.inventory).toHaveLength(3)
            expect(f.adventure.walletFor(f.player.id).gold).toBe(0)
            return
        }
        expect(f.turnIn(id).accepted).toBe(true)
        expect(f.turnIn(id).accepted).toBe(true)
        expect(f.player.inventory).toMatchObject([
            { itemId: 'food', expiresAt: promisedExpiry },
        ])
        expect(
            f.issuer.inventory.find((item) => item.itemId === 'food')?.quantity
        ).toBe(2)
        expect(f.adventure.walletFor(f.player.id).gold).toBe(10)
    }
)
