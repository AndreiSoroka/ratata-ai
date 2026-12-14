import {
    ABANDONED_FARM_LOCATION_ID,
    ARTISAN_STARS,
    CENTER_LOCATION_ID,
    FARM_ACTION_COOLDOWN_MS,
    FARM_GROW_MS,
    FARM_LOCATION_ID,
    FARM_PLOTS,
    FARM_SOW_ENERGY,
    FARM_SOW_MS,
    FARMING_RULES,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import { retireCharacter } from '../src/game/characterLife'
import { FARMING_STARS } from '../src/game/constellationFarming'
import { hasStar } from '../src/game/constellations'
import { isAdventureCommand } from '../src/game/extraCommands'
import {
    countInventoryItem,
    createItemInstance,
    inventoryCapacity,
} from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { snapshotProfessionAction } from '../src/game/professionAction'
import { act, advance, farmer, fixture, plotAt, state } from './farmingFixture'

describe('shared municipal farm', () => {
    it('starts with one ripe bed at the northern farm and only sends local detached snapshots', () => {
        const { service, actor, ripe } = fixture()
        expect(FARM_PLOTS).toHaveLength(3)
        const plots = service.snapshot(actor.id, FARM_LOCATION_ID).farmPlots
        expect(plots.map((plot) => plot.phase)).toEqual([
            'ripe',
            'bare',
            'bare',
        ])
        for (const { id } of WORLD_LOCATION_DEFINITIONS.filter(
            ({ id }) =>
                id !== FARM_LOCATION_ID && id !== ABANDONED_FARM_LOCATION_ID
        )) {
            expect(service.snapshot(actor.id, id).farmPlots).toEqual([])
        }
        const detached = state(service, actor).farmPlots[0]
        if (detached === undefined) {
            throw new Error('Missing plot snapshot')
        }
        detached.phase = 'bare'
        detached.position.x = -1
        expect(state(service, actor).farmPlots[0]).toMatchObject({
            phase: 'ripe',
            position: ripe.position,
        })
    })

    it('awards a shared ripe harvest once when two players race and replay', () => {
        const { service, clock, ripe } = fixture()
        const first = farmer('first', ripe)
        const second = farmer('second', ripe)
        expect(act(service, first, ripe, 'harvest')).toEqual([
            {
                actorId: first.id,
                plotId: ripe.id,
                kind: 'farm_harvest',
                amount: 3,
            },
        ])
        expect(act(service, second, ripe, 'harvest')).toEqual([])
        clock.now += 800
        expect(act(service, first, ripe, 'harvest')).toEqual([])
        expect(state(service, first).materials.grain).toBe(3)
        expect(state(service, second).materials.grain).toBe(0)
        expect(state(service, second).farmPlots[0]?.phase).toBe('bare')
        const latecomer = farmer('new-identity', ripe)
        expect(act(service, latecomer, ripe, 'harvest')).toEqual([])
        expect(ripe.initiallyRipe).toBe(true)
    })
})

describe('timed farm sowing', () => {
    it.each(['network_player', 'scripted'] as const)(
        'requires a timed sow before the same 45-second growth for %s controllers',
        (controllerKind) => {
            const f = fixture()
            const { service, clock, bare } = f
            const actor = farmer(controllerKind, bare, controllerKind)
            actor.inventory.push(createItemInstance('wheat_seed', 2))
            const energy = actor.energy
            expect(act(service, actor, bare, 'sow')).toEqual([])
            expect(snapshotProfessionAction(actor, clock.now)).toEqual({
                kind: 'sowing',
                startedAt: clock.now,
                completesAt: clock.now + FARM_SOW_MS,
            })
            expect(advance(f, 999)).toEqual([])
            expect(actor.energy).toBe(energy)
            expect(advance(f, 1)).toEqual([])
            expect(actor.energy).toBeCloseTo(energy - 4.6)
            actor.applyRegen(1_000, false, true, clock.now + 1_000)
            expect(actor.energy).toBeCloseTo(energy - 4.6)
            expect(advance(f, FARM_SOW_MS - 1_001)).toEqual([])
            expect(actor.energy).toBeCloseTo(energy - 64.4)
            expect(actor.progression.farmPractice).toBeUndefined()
            expect(advance(f, 1)).toEqual([
                {
                    actorId: actor.id,
                    plotId: bare.id,
                    kind: 'farm_sow',
                },
            ])
            const readyAt = clock.now + FARM_GROW_MS
            expect(snapshotProfessionAction(actor, clock.now)).toBeUndefined()
            expect(state(service, actor).farmPlots[1]).toMatchObject({
                phase: 'growing',
                readyAt,
            })
            expect(actor.energy).toBeCloseTo(energy - FARM_SOW_ENERGY)
            expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(1)
            act(service, actor, bare, 'sow')
            clock.now += FARM_ACTION_COOLDOWN_MS
            act(service, actor, bare, 'sow')
            act(service, actor, bare, 'harvest')
            expect(actor.energy).toBeCloseTo(energy - FARM_SOW_ENERGY)
            expect(state(service, actor).materials.grain).toBe(0)
            clock.now = readyAt - 1
            expect(state(service, actor).farmPlots[1]?.phase).toBe('growing')
            expect(act(service, actor, bare, 'harvest')).toEqual([])
            clock.now = readyAt
            expect(state(service, actor).farmPlots[1]?.phase).toBe('ripe')
            act(service, actor, bare, 'harvest')
            expect(state(service, actor).materials.grain).toBe(3)
            expect(actor.progression.farmPractice).toEqual({
                sow: 1,
                harvest: 1,
            })
            expect(hasStar(actor, ARTISAN_STARS.root)).toBe(true)
            expect(hasStar(actor, FARMING_STARS.thriftySowing)).toBe(true)
            expect(actor.progression.masteries.artisan.experience).toBe(0n)
            expect(actor.progression.artisanPractice).toBeUndefined()
            expect(state(service, actor).farmPlots[1]).toMatchObject({
                phase: 'bare',
                readyAt: 0,
            })
            clock.now += FARM_ACTION_COOLDOWN_MS
            act(service, actor, bare, 'sow')
            expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
            expect(actor.energy).toBeCloseTo(
                energy - FARM_SOW_ENERGY - FARMING_RULES.sowEnergy
            )
            expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(0)
            expect(state(service, actor).farmPlots[1]?.readyAt).toBe(
                clock.now + FARM_GROW_MS
            )
        }
    )

    it('keeps elapsed costs when sowing is interrupted and gives no life practice', () => {
        const f = fixture()
        const { bare, clock, service } = f
        const actor = new GameCharacter({
            id: 'human',
            nickname: 'human',
            archetype: 'human',
            heroClass: 'arcanist',
            controllerKind: 'network_player',
            spawnPosition: bare.position,
            locationId: bare.locationId,
        })
        actor.inventory.push(createItemInstance('wheat_seed'))
        actor.progression.constellations.opened.add('life.rest')
        const completesAt = clock.now + FARM_SOW_MS
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(advance(f, 3_000)).toEqual([])
        const paidEnergy = 3 * 4.6
        expect(actor.energy).toBeCloseTo(100 - paidEnergy)
        actor.interruptWork?.()
        expect(actor.actionLockUntil).toBe(0)
        actor.lockAction(clock.now, completesAt - clock.now)
        expect(actor.actionLockUntil).toBe(completesAt)
        expect(snapshotProfessionAction(actor, clock.now)).toBeUndefined()
        expect(advance(f, FARM_SOW_MS)).toEqual([])
        expect(actor.energy).toBeCloseTo(100 - paidEnergy)
        expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(1)
        expect(state(service, actor).farmPlots[1]?.phase).toBe('bare')
        expect(
            actor.progression.constellations.lifeEnergy.recentSpends
        ).toEqual([])
        actor.applyRegen(3_000, false, true, clock.now + 3_000)
        expect(actor.energy).toBe(100)
        expect(actor.progression.farmPractice).toBeUndefined()
    })
})

describe('farm work validation', () => {
    it.each([
        [
            'dead',
            (actor: GameCharacter) => {
                actor.alive = false
            },
        ],
        [
            'offline',
            (actor: GameCharacter) => {
                actor.tags.add('offline')
            },
        ],
        [
            'remote',
            (actor: GameCharacter) => {
                actor.position.x += 49
            },
        ],
        [
            'another location',
            (actor: GameCharacter) => {
                actor.locationId = CENTER_LOCATION_ID
            },
        ],
        [
            'stunned',
            (actor: GameCharacter) => {
                actor.stunUntil = 2_000
            },
        ],
        [
            'action locked',
            (actor: GameCharacter) => {
                actor.lockAction(1_000, 500)
            },
        ],
    ] as const)(
        'rejects %s actors without changing plots or materials',
        (_, invalidate) => {
            const { service, bare, ripe } = fixture()
            for (const [plot, action] of [
                [bare, 'sow'],
                [ripe, 'harvest'],
            ] as const) {
                const actor = farmer(action, plot)
                actor.inventory.push(createItemInstance('wheat_seed'))
                const energy = actor.energy
                invalidate(actor)
                expect(act(service, actor, plot, action)).toEqual([])
                expect(actor.energy).toBe(energy)
                expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(
                    1
                )
                expect(state(service, actor).materials.grain).toBe(0)
            }
            expect(
                service
                    .snapshot('observer', bare.locationId)
                    .farmPlots.map((plot) => plot.phase)
            ).toEqual(['ripe', 'bare', 'bare'])
        }
    )

    it('requires real labor, validates unknown plots, and includes the exact 48px reach boundary', () => {
        const f = fixture()
        const { service, actor, bare } = f
        actor.inventory.push(createItemInstance('wheat_seed'))
        actor.energy = FARM_SOW_ENERGY - 1
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(1)
        actor.energy = FARM_SOW_ENERGY
        expect(act(service, actor, { ...bare, id: 'invented' }, 'sow')).toEqual(
            []
        )
        actor.position.x += 48
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
        expect(actor.energy).toBe(0)
        expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(0)
    })

    it('shares the labor cooldown with gathering and prevents instant harvest after sowing elsewhere', () => {
        const { clock, bare, ripe, actor, navigation } = fixture()
        actor.inventory.push(createItemInstance('wheat_seed'))
        const service = new AdventureService({
            now: () => clock.now,
            farmRandom: () => 0,
            resourceNodes: [
                {
                    id: 'herbs',
                    locationId: bare.locationId,
                    position: bare.position,
                    kind: 'herbs',
                    remaining: 1,
                },
            ],
        })
        service.handle(actor, { type: 'gather', nodeId: 'herbs' }, [])
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(service.advanceFarmSowing(clock.now, () => navigation)).toEqual(
            []
        )
        clock.now += FARM_ACTION_COOLDOWN_MS
        expect(act(service, actor, bare, 'sow')).toEqual([])
        clock.now += FARM_SOW_MS
        expect(
            service.advanceFarmSowing(clock.now, () => navigation)
        ).toHaveLength(1)
        actor.position = { ...ripe.position }
        expect(act(service, actor, ripe, 'harvest')).toEqual([])
        clock.now += FARM_ACTION_COOLDOWN_MS
        expect(act(service, actor, ripe, 'harvest')).toHaveLength(1)
    })
})

describe('sowing seed costs', () => {
    it.each(['network_player', 'scripted'] as const)(
        'requires an actual carried seed rather than grain for %s controllers',
        (controllerKind) => {
            const f = fixture()
            const { service, bare } = f
            const actor = farmer(controllerKind, bare, controllerKind)
            actor.inventory.push(createItemInstance('grain', 3))
            const energy = actor.energy
            expect(act(service, actor, bare, 'sow')).toEqual([])
            expect(actor.energy).toBe(energy)
            expect(countInventoryItem(actor.inventory, 'grain')).toBe(3)
            expect(state(service, actor).farmPlots[1]?.phase).toBe('bare')
            expect(state(service, actor).notice).toContain('1 семя пшеницы')
            actor.inventory.push(createItemInstance('wheat_seed'))
            expect(act(service, actor, bare, 'sow')).toEqual([])
            expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
            expect(actor.energy).toBe(energy - FARM_SOW_ENERGY)
            expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(0)
        }
    )

    it('does not consume another seed when two actors race to sow the same bed', () => {
        const f = fixture()
        const { service, bare } = f
        const first = farmer('first', bare)
        const second = farmer('second', bare)
        first.inventory.push(createItemInstance('wheat_seed'))
        second.inventory.push(createItemInstance('wheat_seed'))
        const energy = second.energy
        expect(act(service, first, bare, 'sow')).toEqual([])
        expect(act(service, second, bare, 'sow')).toEqual([])
        const completesAt = service.pendingFarmSow(first)?.completesAt
        expect(completesAt).toBe(f.clock.now + FARM_SOW_MS)
        expect(advance(f, 1)).toEqual([])
        expect(act(service, first, bare, 'sow')).toEqual([])
        expect(service.pendingFarmSow(first)?.completesAt).toBe(completesAt)
        expect(advance(f, FARM_SOW_MS - 1)).toEqual([
            { actorId: first.id, plotId: bare.id, kind: 'farm_sow' },
        ])
        expect(countInventoryItem(first.inventory, 'wheat_seed')).toBe(0)
        expect(countInventoryItem(second.inventory, 'wheat_seed')).toBe(1)
        expect(second.energy).toBe(energy)
    })
})

describe('frozen harvest seed drops', () => {
    it.each([
        [0, 0],
        [0.499_999, 0],
        [0.5, 1],
        [0.799_999, 1],
        [0.8, 2],
        [0.949_999, 2],
        [0.95, 3],
        [0.999_999, 3],
    ])(
        'resolves random roll %s to %s seeds alongside three grain',
        (roll, seeds) => {
            const { service, ripe } = fixture(() => roll)
            const actor = farmer('harvester', ripe)
            expect(act(service, actor, ripe, 'harvest')).toHaveLength(1)
            expect(countInventoryItem(actor.inventory, 'grain')).toBe(3)
            expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(
                seeds
            )
        }
    )

    it('keeps the complete hidden yield through snapshots, full-bag failures and another harvester', () => {
        const farmRandom = vi.fn(() => 0.99)
        const { service, ripe, actor } = fixture(farmRandom)
        actor.position = { ...ripe.position }
        actor.inventory.push(
            createItemInstance('grain', 6),
            ...Array.from({ length: inventoryCapacity - 1 }, () =>
                createItemInstance('food')
            )
        )
        const rolls = farmRandom.mock.calls.length
        const inventory = structuredClone(actor.inventory)
        farmRandom.mockReturnValue(0)
        expect(state(service, actor).farmPlots[0]).toEqual({
            id: ripe.id,
            locationId: ripe.locationId,
            position: ripe.position,
            crop: ripe.crop,
            name: ripe.name,
            number: ripe.number,
            phase: 'ripe',
            readyAt: 0,
        })
        expect(act(service, actor, ripe, 'harvest')).toEqual([])
        expect(act(service, actor, ripe, 'harvest')).toEqual([])
        expect(actor.inventory).toEqual(inventory)
        expect(state(service, actor).farmPlots[0]?.phase).toBe('ripe')
        const second = farmer('second', ripe)
        expect(act(service, second, ripe, 'harvest')).toHaveLength(1)
        expect(countInventoryItem(second.inventory, 'grain')).toBe(3)
        expect(countInventoryItem(second.inventory, 'wheat_seed')).toBe(3)
        expect(farmRandom).toHaveBeenCalledTimes(rolls)
        expect(act(service, actor, ripe, 'harvest')).toEqual([])
    })

    it('rolls again only for a successful new sow, never for rejected work or snapshot reads', () => {
        const farmRandom = vi.fn(() => 0)
        const f = fixture(farmRandom)
        const { service, bare, clock, actor } = f
        const initialRolls = farmRandom.mock.calls.length
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(act(service, actor, bare, 'harvest')).toEqual([])
        state(service, actor)
        expect(farmRandom).toHaveBeenCalledTimes(initialRolls)
        actor.inventory.push(createItemInstance('wheat_seed', 2))
        farmRandom.mockReturnValue(0.8)
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(farmRandom).toHaveBeenCalledTimes(initialRolls)
        expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
        expect(farmRandom).toHaveBeenCalledTimes(initialRolls + 1)
        expect(act(service, actor, bare, 'sow')).toEqual([])
        farmRandom.mockReturnValue(0)
        clock.now += FARM_GROW_MS
        expect(act(service, actor, bare, 'harvest')).toHaveLength(1)
        expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(3)
        expect(farmRandom).toHaveBeenCalledTimes(initialRolls + 1)
        clock.now += FARM_ACTION_COOLDOWN_MS
        expect(act(service, actor, bare, 'sow')).toEqual([])
        expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
        expect(farmRandom).toHaveBeenCalledTimes(initialRolls + 2)
    })
})

describe('harvested grain', () => {
    it('keeps harvested grain on its living identity and removes it at retirement', () => {
        const f = fixture()
        const { service, ripe, bare, clock } = f
        const actor = farmer('baker', ripe)
        act(service, actor, ripe, 'harvest')
        actor.locationId = CENTER_LOCATION_ID
        expect(state(service, actor).materials.grain).toBe(3)

        actor.locationId = bare.locationId
        actor.position = { ...bare.position }
        actor.inventory.push(createItemInstance('wheat_seed'))
        clock.now += FARM_ACTION_COOLDOWN_MS
        act(service, actor, bare, 'sow')
        expect(advance(f, FARM_SOW_MS)).toHaveLength(1)
        clock.now += FARM_GROW_MS
        act(service, actor, bare, 'harvest')
        expect(actor.inventory).toEqual([
            expect.objectContaining({ itemId: 'grain', quantity: 6 }),
        ])
        expect(state(service, actor).materials.grain).toBe(6)
        service.observe([retireCharacter(actor)], () => actor)
        expect(state(service, actor).materials.grain).toBe(0)
        expect(state(service, actor).farmPlots[0]?.phase).toBe('bare')
    })
})

describe('farm command boundary', () => {
    it('accepts only intentions and strips client-supplied reward and owner fields', () => {
        const message = {
            type: 'farm_action',
            plotId: plotAt(0).id,
            action: 'harvest',
        }
        const parsed = parseClientMessage(
            JSON.stringify({
                ...message,
                actorId: 'someone-else',
                amount: 1_000,
                readyAt: 0,
                sowingUntil: 0,
            })
        )
        expect(parsed).toEqual({ message })
        if (parsed.message === undefined) {
            throw new Error('Missing parsed farm intention')
        }
        expect(isAdventureCommand(parsed.message)).toBe(true)
        expect(
            parseClientMessage(
                JSON.stringify({ type: 'trade', itemId: 'bake_bread' })
            ).error
        ).toBeDefined()
    })

    it.each([
        { plotId: '', action: 'sow' },
        { plotId: ' ', action: 'sow' },
        { plotId: 'x'.repeat(101), action: 'sow' },
        { plotId: 3, action: 'harvest' },
        { plotId: 'farm', action: 'grow' },
        { plotId: 'farm', action: undefined },
    ])('rejects malformed farm command $plotId/$action', (fields) => {
        const result = parseClientMessage(
            JSON.stringify({ type: 'farm_action', ...fields })
        )
        expect(result.error).toBeDefined()
        expect(result.message).toBeUndefined()
    })
})
