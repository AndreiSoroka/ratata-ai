import {
    CENTER_LOCATION_ID,
    FARM_WORK_CYCLE_MS,
    FARM_WORK_GRAIN,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { EconomyWorkerController } from '../src/game/economyWorkers'
import { FarmerSimulation } from './farmerSupplyFixture'

describe('municipally supplied farming uses the ordinary character commands', () => {
    it('sows a carried seed without requesting a municipal advance', () => {
        const test = new FarmerSimulation({ seeds: 1 })
        test.runUntil(() =>
            test.events.some((event) => event.kind === 'farm_sow')
        )
        expect(
            test.records.filter(
                (record) => record.message.type === 'farm_supply'
            )
        ).toEqual([])
        expect(test.count('wheat_seed')).toBe(0)
        expect(
            test.records.find((record) => record.message.type === 'farm_action')
        ).toMatchObject({
            message: { action: 'sow' },
            result: { accepted: true },
            seedsBefore: 1,
            seedsAfter: 1,
        })
    })

    it('walks for grain exchanges and free advances while retail seeds and starting gold are exhausted', () => {
        const test = new FarmerSimulation({ grain: 1 })
        test.emptyRetailSeeds()
        test.tick()
        test.service.drainGold(test.worker.id)
        test.runUntil(
            () =>
                test.events.filter((event) => event.kind === 'farm_harvest')
                    .length >= 4,
            20_000
        )
        const supplies = test.records.filter(
            (record) => record.message.type === 'farm_supply'
        )
        expect(supplies.length).toBeGreaterThanOrEqual(3)
        expect(supplies.filter((record) => !record.result.accepted)).toEqual([])
        expect(supplies[0]).toMatchObject({
            locationId: CENTER_LOCATION_ID,
            grainBefore: 1,
            grainAfter: 0,
            seedsBefore: 0,
            seedsAfter: 1,
            goldBefore: 0,
        })
        expect(
            supplies.some(
                (record) => record.grainBefore === 0 && record.grainAfter === 0
            )
        ).toBe(true)
        expect(supplies.every((record) => record.seedsAfter === 1)).toBe(true)
        expect(test.stock('wheat_seed')).toBe(0)
        expect(test.locationsVisited.has(CENTER_LOCATION_ID)).toBe(true)
        expect(test.locationsVisited.has(test.plot.locationId)).toBe(true)
        expect(test.movedPixels).toBeGreaterThan(1000)
        expect(
            test.records
                .filter((record) => record.message.type === 'farm_action')
                .every((record) => record.result.accepted)
        ).toBe(true)
        expect(
            test.records
                .filter((record) => record.message.type === 'market_trade')
                .every(
                    (record) =>
                        record.message.type === 'market_trade' &&
                        record.message.side === 'sell'
                )
        ).toBe(true)
    })
})

describe('municipal farm work recovers without bypassing the quota', () => {
    it.each(['missing supplier', 'blocked route'] as const)(
        'pauses an unfinished batch after a %s, preserves its quota and delivers surplus grain when access returns',
        (failure) => {
            const test = new FarmerSimulation({ grain: 3, failure })
            test.tick()
            expect(test.service.farmSupply.remaining(test.worker.id)).toBe(
                FARM_WORK_GRAIN
            )
            for (let step = 0; step < 100; step += 1) {
                test.tick()
            }
            expect(
                test.records.filter(
                    (record) => record.message.type === 'farm_action'
                )
            ).toEqual([])
            expect(test.count('grain')).toBe(3)
            test.restoreAccess()
            test.runUntil(() =>
                test.records.some(
                    (record) =>
                        record.message.type === 'market_trade' &&
                        record.result.accepted
                )
            )
            expect(test.count('grain')).toBe(1)
            expect(test.service.farmSupply.remaining(test.worker.id)).toBe(
                FARM_WORK_GRAIN
            )
            expect(
                test.records.find(
                    (record) => record.message.type === 'market_trade'
                )
            ).toMatchObject({
                message: { side: 'sell', itemId: 'grain', quantity: 2 },
                result: { accepted: true },
                grainBefore: 3,
                grainAfter: 1,
            })
        }
    )

    it('keeps a lost advance quota across controller replacement until the server work deadline', () => {
        const test = new FarmerSimulation()
        test.runUntil(() =>
            test.records.some(
                (record) =>
                    record.message.type === 'farm_supply' &&
                    record.result.accepted
            )
        )
        const seed = test.worker.inventory.find(
            (item) => item.itemId === 'wheat_seed'
        )
        if (seed === undefined) {
            throw new Error('Missing municipal seed')
        }
        test.world
            .get(test.worker.locationId)
            .inventory.applyInventoryAction(
                test.worker,
                'drop',
                seed.instanceId,
                test.now
            )
        expect(test.count('wheat_seed')).toBe(0)
        test.controller = new EconomyWorkerController('farmer')
        test.runUntil(() => test.now >= FARM_WORK_CYCLE_MS - 1000)
        expect(test.service.farmSupply.remaining(test.worker.id)).toBe(0)
        expect(
            test.records.filter(
                (record) => record.message.type === 'farm_supply'
            )
        ).toHaveLength(1)
        expect(
            test.events.filter((event) => event.kind === 'farm_sow')
        ).toEqual([])
        test.runUntil(
            () =>
                test.records.filter(
                    (record) => record.message.type === 'farm_supply'
                ).length === 2
        )
        expect(test.now).toBeGreaterThanOrEqual(FARM_WORK_CYCLE_MS)
        expect(test.count('wheat_seed')).toBe(1)
    })
})
