import {
    ARTISAN_STARS,
    FARM_ACTION_COOLDOWN_MS,
    FARM_GROW_MS,
    FARM_HARVEST_GRAIN,
    FARM_SOW_ENERGY,
    FARM_SOW_MS,
    FARMING_RULES,
    formatAuthoredText,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { retireCharacter } from '../src/game/characterLife'
import { FARMING_STARS } from '../src/game/constellationFarming'
import { hasStar } from '../src/game/constellations'
import {
    countInventoryItem,
    createItemInstance,
    inventoryCapacity,
} from '../src/game/inventory'
import { resourceChecks } from '../src/game/resourceObservation'
import { createEconomyWorkers } from '../src/game/workerSpawns'
import { required } from './containerTestHelpers'
import { act, advance, beginSow, fixture, state } from './farmingFixture'

describe('farming constellation practice', () => {
    it('can reap first and then sow a different bed, keeping later perks on later actions', () => {
        const f = fixture()
        const { actor, service, ripe, bare } = f
        actor.position = { ...ripe.position }
        expect(act(service, actor, ripe, 'harvest')).toHaveLength(1)
        expect(actor.progression.farmPractice).toEqual({ sow: 0, harvest: 1 })
        expect(hasStar(actor, ARTISAN_STARS.root)).toBe(false)
        actor.position = { ...bare.position }
        actor.inventory.push(createItemInstance('wheat_seed'))
        advance(f, FARM_ACTION_COOLDOWN_MS)
        const energy = actor.energy
        expect(beginSow(f, actor)).toMatchObject({
            accepted: true,
            events: [],
            farmSowing: {
                state: 'pending',
                plotId: bare.id,
                completesAt: f.clock.now + FARM_SOW_MS,
            },
        })
        expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(1)
        expect(actor.energy).toBe(energy)
        expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
        expect(actor.energy).toBe(energy - FARM_SOW_ENERGY)
        expect(actor.progression.farmPractice).toEqual({ sow: 1, harvest: 1 })
        expect(hasStar(actor, FARMING_STARS.thriftySowing)).toBe(true)
        const notice = required(state(service, actor).noticeMessage)
        expect(formatAuthoredText(notice, 'ru')).toContain('45 с.')
        expect(formatAuthoredText(notice, 'en')).toContain('45 seconds')
    })

    it('applies each new farming star to subsequent actions', () => {
        const f = fixture()
        const { actor, service, bare } = f
        actor.inventory.push(
            createItemInstance('wheat_seed', 9),
            createItemInstance('wheat_seed', 8)
        )
        for (let cycle = 1; cycle <= 17; cycle += 1) {
            actor.energy = actor.config.resources.maxEnergy
            const duration = cycle <= 3 ? FARM_SOW_MS : FARMING_RULES.sowMs
            const growth = cycle <= 6 ? FARM_GROW_MS : FARMING_RULES.growMs
            expect(beginSow(f, actor).farmSowing?.completesAt).toBe(
                f.clock.now + duration
            )
            expect(advance(f, duration - 1)).toEqual([])
            expect(advance(f, 1)).toHaveLength(1)
            expect(state(service, actor).farmPlots[1]).toMatchObject({
                phase: 'growing',
                readyAt: f.clock.now + growth,
            })
            advance(f, growth)
            expect(act(service, actor, bare, 'harvest')[0]?.amount).toBe(
                cycle <= 16 ? FARM_HARVEST_GRAIN : FARMING_RULES.harvestGrain
            )
            expect(hasStar(actor, FARMING_STARS.measuredSowing)).toBe(
                cycle >= 3
            )
            expect(hasStar(actor, FARMING_STARS.quickSprout)).toBe(cycle >= 6)
            expect(hasStar(actor, FARMING_STARS.fullSheaf)).toBe(cycle >= 16)
            advance(f, FARM_ACTION_COOLDOWN_MS)
        }
    })

    it('starts the authored farmer with Full Sheaf and applies it to her first harvest', () => {
        const f = fixture()
        const { service, bare } = f
        const { character: agafya } = required(
            createEconomyWorkers(f.navigation).find(
                ({ character }) => character.id === 'npc_farmer_1'
            )
        )
        expect(agafya.progression.farmPractice).toEqual({
            sow: 16,
            harvest: 16,
        })
        expect(agafya.progression.masteries.artisan).toEqual({
            level: 0,
            experience: 0n,
        })
        expect(countInventoryItem(agafya.inventory, 'wheat_seed')).toBe(10)
        expect(countInventoryItem(agafya.inventory, 'grain')).toBe(0)
        for (const id of [
            ARTISAN_STARS.root,
            FARMING_STARS.thriftySowing,
            FARMING_STARS.measuredSowing,
            FARMING_STARS.quickSprout,
            FARMING_STARS.fullSheaf,
        ]) {
            expect(hasStar(agafya, id)).toBe(true)
        }
        agafya.locationId = bare.locationId
        agafya.position = { ...bare.position }
        expect(beginSow(f, agafya).farmSowing?.completesAt).toBe(
            f.clock.now + FARMING_RULES.sowMs
        )
        expect(advance(f, FARMING_RULES.sowMs)).toHaveLength(1)
        const notice = required(state(service, agafya).noticeMessage)
        expect(formatAuthoredText(notice, 'ru')).toContain('30 с.')
        expect(formatAuthoredText(notice, 'en')).toContain('30 seconds')
        advance(f, FARMING_RULES.growMs)
        expect(act(service, agafya, bare, 'harvest')[0]?.amount).toBe(
            FARMING_RULES.harvestGrain
        )
        expect(agafya.progression.farmPractice).toEqual({
            sow: 16,
            harvest: 16,
        })
        expect(agafya.progression.masteries.artisan).toEqual({
            level: 0,
            experience: 0n,
        })
        retireCharacter(agafya)
        expect(agafya.progression.farmPractice).toBeUndefined()
    })
})

it('uses the same discounted sowing cost for the private hint and actual payment', () => {
    const f = fixture()
    const { service, actor, bare } = f
    actor.inventory.push(createItemInstance('wheat_seed'))
    actor.energy = FARMING_RULES.sowEnergy * 0.9
    expect(resourceChecks(actor).sow).toBe('energy')
    expect(act(service, actor, bare, 'sow')).toEqual([])
    expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(1)

    actor.progression.constellations.opened.add(ARTISAN_STARS.root)
    actor.progression.constellations.opened.add(FARMING_STARS.thriftySowing)
    actor.progression.constellations.opened.add('life.work')
    expect(resourceChecks(actor)).toMatchObject({
        sow: 'ready',
        sowEnergyCost: FARMING_RULES.sowEnergy * 0.9,
    })
    expect(act(service, actor, bare, 'sow')).toEqual([])
    expect(advance(f, FARM_SOW_MS)[0]?.kind).toBe('farm_sow')
    expect(actor.energy).toBe(0)
    expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(0)
})

it('carries thousandths across installments and catches up on a late tick exactly once', () => {
    const f = fixture()
    const { actor, bare, service } = f
    actor.config.resources = { ...actor.config.resources, maxEnergy: 61 }
    actor.energy = 61
    actor.progression.constellations.opened.add('life.work')
    actor.inventory.push(createItemInstance('wheat_seed'))
    expect(resourceChecks(actor).sowEnergyCost).toBe(37.881)
    expect(act(service, actor, bare, 'sow')).toEqual([])

    expect(advance(f, 1_000)).toEqual([])
    expect(actor.energy).toBeCloseTo(61 - 2.525, 10)
    expect(advance(f, 6_020)).toEqual([])
    expect(actor.energy).toBeCloseTo(61 - 17.677, 10)
    expect(advance(f, 979)).toEqual([])
    expect(actor.energy).toBeCloseTo(61 - 17.677, 10)
    expect(advance(f, 1)).toEqual([])
    expect(actor.energy).toBeCloseTo(61 - 20.203, 10)
    expect(advance(f, 7_320)).toMatchObject([{ kind: 'farm_sow' }])
    expect(actor.energy).toBeCloseTo(61 - 37.881, 10)
    expect(advance(f, 1_000)).toEqual([])
    expect(actor.energy).toBeCloseTo(61 - 37.881, 10)
    expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(0)
})

it.each(['interrupted', 'completed'] as const)(
    'delays recovery from the last paid installment of %s sowing',
    (outcome) => {
        const f = fixture()
        const { actor, clock } = f
        actor.inventory.push(createItemInstance('wheat_seed'))
        const sowing = required(beginSow(f, actor).farmSowing)
        advance(f, 1_000)
        advance(f, outcome === 'completed' ? FARM_SOW_MS - 1_000 : 1_000)
        const paid = actor.energy
        if (outcome === 'interrupted') {
            advance(f, 400)
            actor.interruptWork?.()
        }
        expect(sowing.state).toBe(outcome)
        const remaining = outcome === 'interrupted' ? 600 : 1_000
        actor.applyRegen(remaining, false, true, clock.now + remaining)
        expect(actor.energy).toBe(paid)
        actor.applyRegen(100, false, true, clock.now + remaining + 100)
        expect(actor.energy).toBeCloseTo(paid + 0.6)
    }
)

describe('timed farm work and whole harvests', () => {
    it.each([
        'displacement',
        'death',
        'disconnect',
        'blocked sight',
        'permission',
        'missing seed',
    ] as const)(
        'loses an unfinished sow on %s without scoring or planting',
        (reason) => {
            const f = fixture()
            const { actor, bare, service } = f
            actor.inventory.push(createItemInstance('wheat_seed'))
            const energy = actor.energy
            const sowing = required(beginSow(f, actor).farmSowing)
            expect(state(service, actor).farmPlots[1]?.sowingUntil).toBe(
                sowing.completesAt
            )
            switch (reason) {
                case 'displacement':
                    actor.position.x += 1
                    break
                case 'death':
                    actor.alive = false
                    break
                case 'disconnect':
                    actor.tags.add('offline')
                    break
                case 'blocked sight':
                    vi.spyOn(f.navigation, 'hasLineOfSight').mockReturnValue(
                        false
                    )
                    break
                case 'permission':
                    service.setWorkPermission(() => false)
                    break
                case 'missing seed':
                    actor.inventory.length = 0
                    break
            }
            expect(advance(f, FARM_SOW_MS)).toEqual([])
            expect(sowing.state).toBe('interrupted')
            expect(actor.energy).toBe(energy)
            expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(
                reason === 'missing seed' ? 0 : 1
            )
            expect(actor.progression.farmPractice).toBeUndefined()
            expect(
                service.farmSnapshot(bare.locationId, f.clock.now)[1]
            ).toMatchObject({ phase: 'bare', readyAt: 0 })
            expect(
                service.farmSnapshot(bare.locationId, f.clock.now)[1]
                    ?.sowingUntil
            ).toBeUndefined()
        }
    )

    it.each([false, true])(
        'awards the actual whole harvest when the bonus fits: %s',
        (fitsBonus) => {
            const f = fixture(() => 0.8)
            const { actor, ripe, service } = f
            actor.position = { ...ripe.position }
            actor.progression.constellations.opened.add(FARMING_STARS.fullSheaf)
            actor.inventory.push(
                createItemInstance('grain', 6),
                createItemInstance('wheat_seed', 10),
                ...Array.from({ length: inventoryCapacity - 2 }, () =>
                    createItemInstance('food')
                )
            )
            if (fitsBonus) {
                actor.inventory.pop()
            }
            const grain = fitsBonus ? FARMING_RULES.harvestGrain : 3
            expect(act(service, actor, ripe, 'harvest')[0]?.amount).toBe(grain)
            expect(countInventoryItem(actor.inventory, 'grain')).toBe(6 + grain)
            expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(12)
            const notice = required(state(service, actor).noticeMessage)
            expect(formatAuthoredText(notice, 'ru')).toContain(
                `зерно +${String(grain)}`
            )
            expect(formatAuthoredText(notice, 'en')).toContain(
                `${String(grain)} grain`
            )
            expect(actor.progression.farmPractice).toEqual({
                sow: 0,
                harvest: 1,
            })
        }
    )
})
