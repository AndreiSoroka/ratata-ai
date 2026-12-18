import {
    CENTER_LOCATION_ID,
    FARM_PLOTS,
    FARM_WORK_CYCLE_MS,
    FARM_WORK_GRAIN,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { CITY_COMMODITIES } from '../src/game/cityEconomyStock'
import { EconomyWorkerController } from '../src/game/economyWorkers'
import { grantStartingFarmPractice } from '../src/game/farmingPractice'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { required } from './containerTestHelpers'
import { FarmerSimulation } from './farmerSupplyFixture'

const grainTarget = required(
    CITY_COMMODITIES.find(({ itemId }) => itemId === 'grain')
).target

describe('sowing before an ordinary grain delivery', () => {
    it.each([FARM_PLOTS.length, 1])(
        'sows %i reachable beds with carried seed before leaving for a sale',
        (seeds) => {
            const test = new FarmerSimulation({ seeds, grain: 5 })
            grantStartingFarmPractice(test.worker)
            test.stockGrainTo(grainTarget - 1)

            test.runUntil(() => test.locationsVisited.has(CENTER_LOCATION_ID))

            expect(test.records.map(({ message }) => message)).toEqual(
                FARM_PLOTS.slice(0, seeds).map(({ id }) => ({
                    type: 'farm_action',
                    plotId: id,
                    action: 'sow',
                }))
            )
            expect(
                test.events.filter(({ kind }) => kind === 'farm_sow')
            ).toHaveLength(seeds)
            expect(test.count('wheat_seed')).toBe(0)
            expect(test.service.farmSupply.remaining(test.worker.id)).toBe(
                FARM_WORK_GRAIN
            )
            test.runUntil(() =>
                test.records.some(
                    ({ message, result }) =>
                        message.type === 'market_trade' && result.accepted
                )
            )
            expect(test.count('grain')).toBe(1)
        }
    )
})

describe('sow-before-delivery route selection', () => {
    it('waits at a reachable bed and sows it when the nearest is blocked', () => {
        const test = new FarmerSimulation({ seeds: 3, grain: 5 })
        test.stockGrainTo(grainTarget - 1)
        const navigation = test.world.get(test.plot.locationId).navigation
        const blocked = navigation.worldToTile(test.plot.position)
        navigation.setPlotObstacle(
            blocked.y * navigation.grid.width + blocked.x,
            true
        )
        test.worker.position = {
            x: test.plot.position.x + 14,
            y: test.plot.position.y,
        }
        test.worker.energy = 0
        const paths = vi.spyOn(navigation, 'findPathWorld')

        test.tick()
        const firstAttempts = paths.mock.calls.length
        expect(firstAttempts).toBeGreaterThan(0)
        expect(test.records).toHaveLength(0)
        expect(readWorkerActivity(test.worker)?.reason).toBe('break')
        for (let step = 0; step < 5; step += 1) {
            test.tick()
        }
        expect(paths.mock.calls).toHaveLength(firstAttempts)
        expect(test.worker.hasPath()).toBe(false)
        test.runUntil(() => test.records.length > 0)

        const nextPlot = required(FARM_PLOTS[1])
        expect(test.records[0]).toMatchObject({
            message: {
                type: 'farm_action',
                plotId: nextPlot.id,
                action: 'sow',
            },
            result: { accepted: true },
        })
        expect(test.controller.incidentTarget).toMatchObject({
            sourceId: nextPlot.id,
        })
    })

    it('keeps the active sowing route and revisits a blocked bed after it reopens', () => {
        const test = new FarmerSimulation({ seeds: 3, grain: 5 })
        grantStartingFarmPractice(test.worker)
        test.stockGrainTo(grainTarget - 1)
        const navigation = test.world.get(test.plot.locationId).navigation
        const blocked = navigation.worldToTile(test.plot.position)
        const cell = blocked.y * navigation.grid.width + blocked.x
        navigation.setPlotObstacle(cell, true)
        test.worker.position = {
            x: test.plot.position.x - 48,
            y: test.plot.position.y - 160,
        }
        const paths = vi.spyOn(navigation, 'findPathWorld')
        const plansToBlockedBed = () =>
            paths.mock.calls.filter(
                ([, end]) =>
                    end.x === test.plot.position.x &&
                    end.y === test.plot.position.y
            ).length

        test.tick()
        const firstAttempts = plansToBlockedBed()
        const nextPlot = required(FARM_PLOTS[1])
        expect(firstAttempts).toBeGreaterThan(0)
        expect(test.controller.incidentTarget?.sourceId).toBe(nextPlot.id)

        for (let step = 0; step < 5; step += 1) {
            test.tick()
        }

        expect(plansToBlockedBed()).toBe(firstAttempts)
        expect(test.worker.hasPath()).toBe(true)
        navigation.setPlotObstacle(cell, false)
        test.runUntil(() =>
            test.events.some(
                ({ kind, plotId }) =>
                    kind === 'farm_sow' && plotId === test.plot.id
            )
        )
        expect(
            test.events.find(({ kind }) => kind === 'farm_sow')?.plotId
        ).toBe(nextPlot.id)
    })

    // Exhausting the unreachable routes is expensive on a loaded test runner.
    // The simulation still has the same fixed tick budget.
    it('can deliver when no northern bed is reachable', () => {
        const test = new FarmerSimulation({ seeds: 3, grain: 5 })
        test.stockGrainTo(grainTarget - 1)
        test.worker.position = { x: 800, y: test.plot.position.y }
        const navigation = test.world.get(test.plot.locationId).navigation
        navigation.setResourceObstacles([
            {
                x: 40 * navigation.grid.tileWidth,
                y: 0,
                width: navigation.grid.tileWidth,
                height: navigation.summary.worldHeight,
            },
        ])

        test.runUntil(() => test.records.length > 0)

        expect(test.records[0]).toMatchObject({
            message: { type: 'market_trade', side: 'sell' },
            result: { accepted: true },
        })
        expect(test.count('wheat_seed')).toBe(3)
    }, 30_000)
})

it('flees a visible threat before sowing or delivering', () => {
    const test = new FarmerSimulation({ seeds: 3, grain: 5 })
    test.stockGrainTo(grainTarget - 1)
    test.visibleThreat = new GameCharacter({
        id: 'farm-slime',
        nickname: 'farm-slime',
        archetype: 'slime',
        controllerKind: 'scripted',
        faction: 'monsters',
        locationId: test.plot.locationId,
        spawnPosition: {
            x: test.plot.position.x + 32,
            y: test.plot.position.y,
        },
    })

    test.tick()

    expect(test.records).toEqual([])
    expect(readWorkerActivity(test.worker)).toMatchObject({
        reason: 'threat',
        intent: 'return',
    })
})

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
