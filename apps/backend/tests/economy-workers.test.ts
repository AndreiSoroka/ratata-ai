import { CENTER_LOCATION_ID, ITEM_DEFINITIONS } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { repairSnapshot } from '../src/game/adventureTrading'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { required } from './containerTestHelpers'
import { economyWorkerFixture, source } from './workerEconomyFixture'

function timberThreshold(
    test: ReturnType<typeof economyWorkerFixture>
): number {
    return Math.ceil(test.row('wood').capacity * 0.8)
}

it('fells a whole adult tree before bringing its real logs to the merchant', () => {
    const test = economyWorkerFixture([source('tree')])
    const openingWood = test.row('wood').stock
    test.run(20_000)
    expect(
        countInventoryItem(test.worker.inventory, 'wood')
    ).toBeGreaterThanOrEqual(2)
    expect(test.remaining('tree')).toBeGreaterThan(0)
    expect(test.deliveries.mock.results).toHaveLength(0)
    test.run(100_000)
    expect(
        test.service.resourceSnapshot(CENTER_LOCATION_ID, 'tree')[0]
    ).toMatchObject({ phase: 'stump', remaining: 0 })
    expect(test.row('wood')).toMatchObject({
        stock: openingWood + 8,
        deliveredLast10Minutes: 8,
    })
    expect(test.deliveries.mock.results).toHaveLength(1)
    expect(test.deliveries.mock.calls[0]?.[3]).toBeGreaterThanOrEqual(80_000)
    expect(test.deliveries.mock.results[0]?.value).toMatchObject({
        accepted: true,
    })
    expect(countInventoryItem(test.worker.inventory, 'wood')).toBe(0)
    expect(test.service.snapshot(test.worker.id).gold).toBe(20)
    expect(test.worker.equipment.weapon?.durability).toBe(976)
    expect(
        test.commands.filter((message) => message.type === 'gather')
    ).toHaveLength(24)
    expect(
        test.commands.some((message) => message.type === 'market_trade')
    ).toBe(false)
})

it('keeps the authored regional order for equally close timber sources', () => {
    const later = {
        ...source('tree'),
        id: 'western-tree',
        locationId: 'map-1-2',
    }
    const earlier = {
        ...source('tree'),
        id: 'northern-tree',
        locationId: 'map-2-1',
    }
    const test = economyWorkerFixture([later, earlier])
    test.run(100)
    expect(readWorkerActivity(test.worker)?.worksite).toMatchObject({
        sourceId: earlier.id,
        locationId: earlier.locationId,
    })
    const snapshot = required(
        test.service.resourceSnapshot(earlier.locationId, earlier.id)[0]
    )
    snapshot.remaining = 0
    expect(
        test.service.resourceSnapshot(earlier.locationId, earlier.id)[0]
            ?.remaining
    ).toBe(8)
})

it('keeps supplies on the worker when dead, too far, blocked by a request, or with no merchant', () => {
    const dead = economyWorkerFixture([source('tree')])
    dead.worker.alive = false
    dead.run(10_000)
    expect(dead.remaining('tree')).toBe(8)
    expect(dead.commands).toHaveLength(0)

    const absent = economyWorkerFixture([source('tree')], {
        merchantPresent: false,
    })
    const openingWood = absent.row('wood').stock
    absent.run(120_000)
    expect(countInventoryItem(absent.worker.inventory, 'wood')).toBe(8)
    expect(absent.row('wood').stock).toBe(openingWood)
    const deposit = () =>
        absent.service.deliverWorkerSupplies(
            absent.worker,
            absent.merchant,
            absent.navigation,
            absent.now()
        )
    expect(deposit().accepted).toBe(false)
    absent.worker.position = { x: 48, y: 72 }
    absent.service.setWorkPermission(
        (_actor, command) => command !== 'worker_delivery'
    )
    expect(deposit().accepted).toBe(false)
    expect(absent.row('wood').stock).toBe(openingWood)
    absent.service.setWorkPermission(() => true)
    expect(deposit().accepted).toBe(true)
    expect(deposit().accepted).toBe(false)
    expect(absent.row('wood').stock).toBe(openingWood + 8)
    expect(absent.service.snapshot(absent.worker.id).gold).toBe(20)
})

it('delivers a whole tree and starts the next trip only below the timber threshold', () => {
    const test = economyWorkerFixture([
        source('tree'),
        source('tree', { x: 248, y: 72 }, 'next-tree'),
        source('tree', { x: 248, y: 136 }, 'last-tree'),
    ])
    const threshold = timberThreshold(test)
    test.stockTo('wood', threshold - 1)
    test.run(120_000)
    expect(test.row('wood').stock).toBe(threshold + 7)
    expect(test.remaining('tree')).toBe(0)
    expect(countInventoryItem(test.worker.inventory, 'wood')).toBe(0)
    expect(readWorkerActivity(test.worker)?.text).toContain('на площади')
    expect(
        Math.hypot(test.worker.position.x - 56, test.worker.position.y - 120)
    ).toBeLessThan(18)
    test.advanceTo(2_100_000)
    test.run(1_000)
    expect(test.row('wood').stock).toBe(threshold)
    expect(test.remaining('next-tree')).toBe(8)

    test.advanceTo(2_400_000)
    test.run(120_000)
    expect(test.row('wood').stock).toBe(threshold + 7)
    const secondTrip = [
        test.remaining('next-tree'),
        test.remaining('last-tree'),
    ]
    expect(secondTrip).toContain(0)
    expect(secondTrip).toContain(8)
    expect(countInventoryItem(test.worker.inventory, 'wood')).toBe(0)
    expect(readWorkerActivity(test.worker)?.text).toContain('у лавки')
    expect(
        Math.hypot(test.worker.position.x - 56, test.worker.position.y - 200)
    ).toBeLessThan(18)
    test.advanceTo(4_800_000)
    test.run(120_000)
    expect(test.row('wood').stock).toBe(threshold + 7)
    expect(test.remaining('next-tree')).toBe(0)
    expect(test.remaining('last-tree')).toBe(0)
    expect(countInventoryItem(test.worker.inventory, 'wood')).toBe(0)
    expect(readWorkerActivity(test.worker)?.text).toContain('у гильдии')
    expect(
        Math.hypot(test.worker.position.x - 56, test.worker.position.y - 280)
    ).toBeLessThan(18)
})

it('finishes the current tree when another supplier fills the timber reserve', () => {
    const test = economyWorkerFixture([source('tree')])
    const threshold = timberThreshold(test)
    test.run(20_000)
    expect(test.remaining('tree')).toBeLessThan(8)
    expect(test.remaining('tree')).toBeGreaterThan(0)
    test.stockTo('wood', threshold)
    test.run(100_000)
    expect(test.remaining('tree')).toBe(0)
    expect(countInventoryItem(test.worker.inventory, 'wood')).toBe(0)
    expect(test.row('wood').stock).toBe(threshold + 8)
    expect(test.row('brushwood').stock).toBe(7)
    expect(readWorkerActivity(test.worker)?.reason).toBe('stock_sufficient')
})

it('replants real saplings after a mature tree falls, using ordinary plant validation', () => {
    const test = economyWorkerFixture(
        [{ ...source('tree', { x: 200, y: 136 }), remaining: 1 }],
        { plantable: true }
    )
    const threshold = timberThreshold(test)
    test.stockTo('wood', threshold - 1)
    test.run(25_000)
    expect(test.row('wood').stock).toBe(threshold)
    const replanted = test.service
        .resourceSnapshot(CENTER_LOCATION_ID)
        .filter((node) => node.phase === 'growing')
    expect(replanted.length).toBeGreaterThanOrEqual(1)
    expect(
        countInventoryItem(test.worker.inventory, 'sapling') + replanted.length
    ).toBe(2)
    expect(test.commands.some((message) => message.type === 'plant_tree')).toBe(
        true
    )
})

it('physically visits the smith for sponsored issued equipment repair', () => {
    const test = economyWorkerFixture([source('tree')])
    test.stockTo('wood', timberThreshold(test))
    const axe = required(test.worker.equipment.weapon)
    const boots = required(test.worker.equipment.boots)
    axe.durability = 0
    boots.durability = 0
    const spare = createItemInstance('stone_axe')
    spare.durability = 0
    expect(repairSnapshot(test.worker).total).toBe(0)
    test.worker.inventory.push(spare)
    expect(repairSnapshot(test.worker).total).toBe(4)
    test.smith.alive = false
    test.run(5_000)
    expect(axe.durability).toBe(0)
    expect(boots.durability).toBe(0)
    test.smith.alive = true
    test.run(10_000)
    expect(axe.durability).toBe(ITEM_DEFINITIONS.axe.maxDurability)
    expect(boots.durability).toBe(ITEM_DEFINITIONS.boots.maxDurability)
    expect(spare.durability).toBe(0)
    expect(test.service.snapshot(test.worker.id).gold).toBe(20)
    expect(test.commands).toContainEqual(
        expect.objectContaining({ type: 'repair_items', expectedTotal: 0 })
    )
})

it('replenishes the timber reserve as residents draw from it', () => {
    const test = economyWorkerFixture(
        [
            source('tree', { x: 200, y: 72 }, 'tree-a'),
            source('tree', { x: 200, y: 120 }, 'tree-b'),
            source('tree', { x: 200, y: 168 }, 'tree-c'),
            source('tree', { x: 200, y: 216 }, 'tree-d'),
            source('tree', { x: 248, y: 72 }, 'tree-e'),
            source('tree', { x: 248, y: 120 }, 'tree-f'),
            source('tree', { x: 248, y: 168 }, 'tree-g'),
        ],
        { plantable: true }
    )
    const threshold = timberThreshold(test)
    test.stockTo('wood', threshold + 7)
    const startingStock = test.row('wood').stock
    let consumed = 0
    let delivered = 0
    for (let interval = 1; interval <= 6; interval += 1) {
        test.run(600_000)
        const stock = test.row('wood')
        expect(stock.stock).toBeGreaterThanOrEqual(threshold - 1)
        consumed += stock.consumedLast10Minutes
        delivered += stock.deliveredLast10Minutes
    }
    expect(consumed).toBe(12)
    expect(delivered).toBeGreaterThan(0)
    expect(test.row('wood').stock).toBe(startingStock + delivered - consumed)
    expect(test.row('wood').consumptionPer10Minutes).toBe(2)
    expect(test.service.snapshot(test.worker.id).gold).toBe(20)
}, 60_000)

it('waits beside the same tree at moving-rate recovery until another strike is affordable', () => {
    const test = economyWorkerFixture([source('tree')])
    test.worker.energy = 0
    for (
        let elapsed = 0;
        elapsed < 4_000 && readWorkerActivity(test.worker)?.reason !== 'break';
        elapsed += 100
    ) {
        test.run(100)
    }
    expect(readWorkerActivity(test.worker)).toMatchObject({ reason: 'break' })
    const energy = test.worker.energy
    const position = { ...test.worker.position }
    test.run(400)
    expect(test.worker.position).toEqual(position)
    expect(test.worker.energy - energy).toBeCloseTo(1.2)
    expect(test.commands).toHaveLength(0)
    test.run(7_000)
    expect(test.commands).toContainEqual({ type: 'gather', nodeId: 'tree' })
})
