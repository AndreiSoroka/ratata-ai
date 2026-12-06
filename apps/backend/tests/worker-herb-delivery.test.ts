import { INVENTORY_CAPACITY } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
    itemQuantity,
} from '../src/game/inventory'
import { RewardReservations } from '../src/game/rewardReservations'
import { required } from './containerTestHelpers'
import { economyWorkerFixture, source } from './workerEconomyFixture'

it('brings timber to Savva and real medicinal plants to Zlata for one stock delivery', () => {
    const test = economyWorkerFixture([])
    const before = test.row('herbs')
    addInventoryItems(test.worker.inventory, [
        createItemInstance('wood'),
        createItemInstance('brushwood'),
        createItemInstance('herbs', 2),
        createItemInstance('common_herb'),
    ])

    test.run(10_000)

    expect(
        test.deliveries.mock.calls.map(([, recipient]) => recipient?.id)
    ).toEqual([test.merchant.id, test.herbalist.id])
    expect(countInventoryItem(test.worker.inventory, 'wood')).toBe(0)
    expect(countInventoryItem(test.worker.inventory, 'brushwood')).toBe(0)
    expect(countInventoryItem(test.worker.inventory, 'herbs')).toBe(0)
    expect(countInventoryItem(test.worker.inventory, 'common_herb')).toBe(1)
    expect(countInventoryItem(test.herbalist.inventory, 'herbs')).toBe(2)
    expect(test.row('herbs').stock).toBe(before.stock)

    // The fixture advances the worker only. Apply Zlata's existing stock step.
    test.service.economy.depositHerbs(test.herbalist, test.now())
    test.service.economy.depositHerbs(test.herbalist, test.now())
    expect(test.row('herbs')).toMatchObject({
        stock: before.stock + 2,
        deliveredLast10Minutes: before.deliveredLast10Minutes + 2,
    })
})

it('skips Zlata without medicinal plants and does not send a worker carrying herbs on an extra trip', () => {
    const test = economyWorkerFixture([])
    addInventoryItems(test.worker.inventory, [
        createItemInstance('wood'),
        createItemInstance('common_herb'),
    ])
    test.run(5_000)
    addInventoryItems(test.worker.inventory, [createItemInstance('herbs')])
    test.run(10_000)

    expect(
        test.deliveries.mock.calls.map(([, recipient]) => recipient?.id)
    ).toEqual([test.merchant.id])
    expect(countInventoryItem(test.worker.inventory, 'herbs')).toBe(1)
    expect(countInventoryItem(test.herbalist.inventory, 'herbs')).toBe(0)
})

it('visits Zlata directly after a scheduled timber trip returns with only herbs', () => {
    const test = economyWorkerFixture([source('tree', { x: 200, y: 72 })])
    addInventoryItems(test.worker.inventory, [createItemInstance('herbs')])
    test.worker.inventory.push(
        ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
            createItemInstance('bone')
        )
    )
    test.run(10_000)

    expect(test.deliveries.mock.calls[0]?.[1]?.id).toBe(test.herbalist.id)
    expect(countInventoryItem(test.herbalist.inventory, 'herbs')).toBe(1)
    expect(countInventoryItem(test.worker.inventory, 'herbs')).toBe(0)
})

it('keeps the herbs when Zlata is unavailable and retries on the next timber return', () => {
    const test = economyWorkerFixture([])
    test.herbalist.alive = false
    addInventoryItems(test.worker.inventory, [
        createItemInstance('wood'),
        createItemInstance('herbs'),
    ])
    test.run(5_000)
    test.herbalist.alive = true
    test.run(5_000)

    expect(
        test.deliveries.mock.calls.map(([, recipient]) => recipient?.id)
    ).toEqual([test.merchant.id])
    expect(countInventoryItem(test.worker.inventory, 'herbs')).toBe(1)

    addInventoryItems(test.worker.inventory, [createItemInstance('wood')])
    test.run(10_000)

    expect(
        test.deliveries.mock.calls.map(([, recipient]) => recipient?.id)
    ).toEqual([test.merchant.id, test.merchant.id, test.herbalist.id])
    expect(countInventoryItem(test.herbalist.inventory, 'herbs')).toBe(1)
})

it('preserves reserved herbs and leaves both bags intact when the handoff is blocked or does not fit', () => {
    const test = economyWorkerFixture([])
    test.worker.position = { x: 24, y: 112 }
    addInventoryItems(test.worker.inventory, [createItemInstance('herbs', 2)])
    const reserved = required(
        test.worker.inventory.find(({ itemId }) => itemId === 'herbs')
    )
    const reservations = new RewardReservations()
    expect(
        reservations.reserve(
            'herb-promise',
            {
                inventory: test.worker.inventory,
                wallet: test.service.walletFor(test.worker.id),
            },
            0,
            [{ instanceId: reserved.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    const before = structuredClone(test.worker.inventory)
    test.herbalist.inventory.push(
        ...Array.from({ length: INVENTORY_CAPACITY }, () =>
            createItemInstance('food')
        )
    )

    const deliver = () =>
        test.service.deliverWorkerSupplies(
            test.worker,
            test.herbalist,
            test.navigation,
            test.now()
        )
    expect(deliver().accepted).toBe(false)
    expect(test.worker.inventory).toEqual(before)
    expect(countInventoryItem(test.herbalist.inventory, 'herbs')).toBe(0)
    test.herbalist.inventory.pop()
    test.service.setWorkPermission(
        (_actor, command) => command !== 'worker_delivery'
    )
    expect(deliver().accepted).toBe(false)
    expect(test.worker.inventory).toEqual(before)

    test.service.setWorkPermission(() => true)
    test.worker.position = { x: 140, y: 112 }
    expect(deliver().accepted).toBe(false)
    expect(test.worker.inventory).toEqual(before)
    test.worker.position = { x: 24, y: 112 }
    expect(deliver().accepted).toBe(true)
    const remainder = required(test.worker.inventory[0])
    expect(test.worker.inventory).toHaveLength(1)
    expect(remainder.instanceId).toBe(reserved.instanceId)
    expect(itemQuantity(remainder)).toBe(1)
    expect(countInventoryItem(test.herbalist.inventory, 'herbs')).toBe(1)
    expect(reservations.valid('herb-promise')).toBe(true)
    expect(deliver().accepted).toBe(false)
})
