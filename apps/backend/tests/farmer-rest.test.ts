import { FARM_WORK_GRAIN } from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { CITY_COMMODITIES } from '../src/game/cityEconomyStock'
import { distance } from '../src/game/math'
import { required } from './containerTestHelpers'
import { FarmerSimulation } from './farmerSupplyFixture'

const { target } = required(
    CITY_COMMODITIES.find(({ itemId }) => itemId === 'grain')
)
const capacity = 2 * target

describe('warehouse-driven farmer rest and deliveries', () => {
    it('sells the carried surplus, takes distinct town rests and resumes only with an open grain deficit', () => {
        const test = new FarmerSimulation({ seeds: 2, grain: 5 })
        test.stockGrainTo(target - 1)
        test.runUntil(() => test.rested('на площади'))
        expect(test.records).toHaveLength(1)
        expect(test.records[0]).toMatchObject({
            message: { type: 'market_trade', side: 'sell', quantity: 5 },
            result: { accepted: true },
            grainBefore: 5,
            grainAfter: 0,
        })
        expect(test.stock('grain')).toBe(target + 4)
        const plaza = { ...test.worker.position }
        expect(distance(plaza, test.clerk.position)).toBeGreaterThanOrEqual(16)
        expect(test.service.farmSupply.remaining(test.worker.id)).toBe(
            FARM_WORK_GRAIN
        )
        for (let step = 0; step < 100; step += 1) {
            test.tick()
        }
        expect(test.worker.position).toEqual(plaza)
        expect(test.records).toHaveLength(1)

        test.stockGrainTo(target - 1)
        test.runUntil(() => test.events.some(({ kind }) => kind === 'farm_sow'))
        expect(test.count('wheat_seed')).toBe(1)
        test.stockGrainTo(target)
        test.runUntil(() => test.rested('у лавки'))
        expect(test.stock('grain')).toBe(target)
        expect(distance(test.worker.position, plaza)).toBeGreaterThan(100)
        expect(test.service.farmSupply.remaining(test.worker.id)).toBe(
            FARM_WORK_GRAIN
        )
        expect(
            test.records.filter(({ message }) => message.type === 'farm_action')
        ).toHaveLength(1)
    })

    it('keeps unsold grain during the same rest until the warehouse needs another delivery', () => {
        const test = new FarmerSimulation({ seeds: 1, grain: 4 })
        test.stockGrainTo(capacity - 1)
        test.runUntil(() => test.rested('на площади'))
        expect(test.stock('grain')).toBe(capacity)
        expect(test.count('grain')).toBe(3)

        test.stockGrainTo(capacity - 1)
        for (let step = 0; step < 100; step += 1) {
            test.tick()
        }
        expect(test.count('grain')).toBe(3)
        expect(test.records).toHaveLength(1)
        expect(test.rested('на площади')).toBe(true)

        test.stockGrainTo(target - 1)
        test.runUntil(() => test.rested('у лавки'))
        expect(test.count('grain')).toBe(0)
        expect(test.stock('grain')).toBe(target + 2)
    })
})
