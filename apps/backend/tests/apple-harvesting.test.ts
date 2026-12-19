import { APPLE_HARVEST, INVENTORY_CAPACITY } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { AdventureResources } from '../src/game/adventureResources'
import { createAdventureState } from '../src/game/adventureState'
import { parseAgentDecision } from '../src/game/agentDecisionParsing'
import { snapshotControl } from '../src/game/characterControl'
import { TREE_GROW_MS } from '../src/game/harvestWork'
import { createItemInstance, itemQuantity } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { projectWorldSound } from '../src/game/worldSound'
import { appleHarvestFixture as fixture } from './appleHarvestFixture'
import { required } from './containerTestHelpers'
import { forestAutoActionFixture } from './forestAutoActionFixture'

describe('apple commands', () => {
    it('ends a controlled picking action immediately without retargeting the tree for wood', () => {
        const f = forestAutoActionFixture(8, 'tree', 'apple')
        f.actor.inventory = []
        const action = {
            kind: 'gather',
            nodeId: 'selected',
            operation: 'pick_apples',
        } as const
        const expected = required(f.read()?.appleHarvest).quantity
        expect(f.start(action)).toBe(true)
        f.tick(0)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(f.start(action, 1_000)).toBe(false)
        f.tick(APPLE_HARVEST.regrowMs)
        expect(f.actor.inventory).toMatchObject([{ itemId: 'food' }])
        expect(f.actor.inventory.map(itemQuantity)).toEqual([expected])
        expect(f.read()?.remaining).toBe(8)
    })

    it('accepts direct and automatic picking intentions through both parsers', () => {
        const gather = { nodeId: 'tree', operation: 'pick_apples' }
        for (const command of [
            { type: 'gather', ...gather },
            { type: 'auto_action', action: { kind: 'gather', ...gather } },
        ]) {
            expect(parseAgentDecision(command)).toEqual(command)
            expect(parseClientMessage(JSON.stringify(command)).message).toEqual(
                command
            )
        }
    })
})

describe('shared standing apple harvest', () => {
    it.each([
        [0, 1],
        [0.84999, 1],
        [0.85, 2],
        [0.96999, 2],
        [0.97, 3],
        [0.9999, 3],
    ])(
        'roll %s gives %s fresh apples without a tool or wood loss',
        (roll, quantity) => {
            const f = fixture('apple', 8, roll)
            delete f.actor.equipment.weapon
            const energy = f.actor.energy
            const before = required(f.resources.snapshot()[0])
            expect(before.appleHarvest).toEqual({ quantity, readyAt: 0 })
            const events = f.pick()
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                kind: 'resource_gather',
                itemId: 'food',
                amount: quantity,
            })
            expect(
                projectWorldSound(required(events[0]), {
                    observer: f.actor,
                    getCharacter: () => f.actor,
                    now: f.clock.now,
                    navigation: f.navigation,
                })
            ).toBeUndefined()
            expect(f.actor.energy).toBe(energy - 1)
            expect(f.actor.inventory.map(itemQuantity)).toEqual([quantity])
            expect(f.actor.inventory).toMatchObject([
                {
                    itemId: 'food',
                    expiresAt: f.realNow() + 2 * 60 * 60_000,
                },
            ])
            expect(f.resources.snapshot()[0]).toEqual({
                ...before,
                appleHarvest: { quantity: 0, readyAt: f.clock.now + 600_000 },
            })
            expect(f.dropped).toEqual([])
            expect(f.random).not.toHaveBeenCalled()
        }
    )

    it('grants the crop once across simultaneous actors and regrows on the server boundary', () => {
        const f = fixture()
        const other = fixture('apple', 8, 0, 'second').actor
        const otherState = createAdventureState()
        const energy = other.energy
        const harvest = () => f.pick(other, otherState)
        expect(f.pick()).toHaveLength(1)
        expect(harvest()).toEqual([])
        expect(f.pick()).toEqual([])
        f.clock.now += APPLE_HARVEST.regrowMs - 1
        f.update()
        expect(harvest()).toEqual([])
        expect(other.energy).toBe(energy)
        expect(other.inventory).toEqual([])
        f.random.mockReturnValue(0.98)
        f.clock.now++
        f.update()
        f.update()
        expect(f.resources.snapshot()[0]?.appleHarvest).toEqual({
            quantity: 3,
            readyAt: 0,
        })
        expect(harvest()[0]).toMatchObject({ amount: 3 })
        expect(f.pick()).toEqual([])
        expect(f.random).toHaveBeenCalledTimes(1)
        expect(other.inventory.map(itemQuantity)).toEqual([3])
        expect(f.actor.inventory).toHaveLength(1)
    })
})

describe('apple harvesting limitations', () => {
    it('does not expose fruit on small trees or saplings', () => {
        const f = fixture()
        for (const change of [
            { treeSize: 'small' },
            { phase: 'growing' },
        ] as const) {
            const resources = new AdventureResources([{ ...f.node, ...change }])
            expect(resources.snapshot()[0]?.appleHarvest).toBeUndefined()
            expect(
                resources.gather(
                    f.actor,
                    f.state,
                    f.node.id,
                    f.clock.now,
                    f.navigation,
                    'pick_apples'
                )
            ).toEqual([])
        }
    })

    it('rejects a partial harvest, then fills the fifth spot and puts the sixth apple in a new slot', () => {
        const f = fixture('apple', 8, 0.9)
        const before = f.resources.snapshot()[0]
        const energy = f.actor.energy
        const durability = f.actor.equipment.weapon?.durability
        const apples = createItemInstance('food', 4, f.realNow() - 1000)
        f.actor.inventory = [
            apples,
            ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
                createItemInstance('wood')
            ),
        ]
        const bag = structuredClone(f.actor.inventory)
        f.random.mockReturnValue(0)
        expect(f.pick()).toEqual([])
        expect(f.pick()).toEqual([])
        expect(f.resources.snapshot()[0]).toEqual(before)
        expect(f.actor.inventory).toEqual(bag)
        expect(f.actor.energy).toBe(energy)
        f.actor.inventory.pop()
        expect(f.pick()[0]).toMatchObject({ amount: 2 })
        expect(f.pick()).toEqual([])
        expect(f.actor.inventory).toHaveLength(INVENTORY_CAPACITY)
        expect(f.actor.inventory[0]).toEqual({ ...apples, quantity: 5 })
        const sixth = required(f.actor.inventory.at(-1))
        expect(sixth.itemId).toBe('food')
        expect(itemQuantity(sixth)).toBe(1)
        expect(sixth.instanceId).not.toBe(apples.instanceId)
        expect(sixth.expiresAt).toBe(f.realNow() + 2 * 60 * 60_000)
        expect(f.actor.equipment.weapon?.durability).toBe(durability)
        expect(f.random).not.toHaveBeenCalled()
    })

    it('picks up a fifth apple in a full bag only once', () => {
        const f = fixture()
        f.actor.inventory = [
            createItemInstance('food', 4, f.realNow()),
            ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
                createItemInstance('wood')
            ),
        ]
        const fruit = createItemInstance('food', 1, f.realNow() - 1000)
        const drop = f.inventory.dropNear(fruit, f.actor.position)
        const pickUp = () =>
            f.inventory.pickupItem(f.actor, drop.id, f.clock.now)
        expect(pickUp()[0]?.kind).toBe('item_pickup')
        expect(pickUp()).toEqual([])
        expect(f.actor.inventory).toHaveLength(INVENTORY_CAPACITY)
        expect(f.actor.inventory[0]).toMatchObject({
            quantity: 5,
            expiresAt: fruit.expiresAt,
        })
    })

    it('preserves prior chopping progress and logging drops, then rejects the fallen tree', () => {
        const f = fixture('apple', 7)
        f.gather()
        f.clock.now += 2_000
        expect(f.pick()).toHaveLength(1)
        f.clock.now += 2_000
        f.gather()
        f.clock.now += 2_000
        expect(f.gather()[0]).toMatchObject({
            kind: 'resource_gather',
            itemId: 'wood',
        })
        expect(f.dropped[0]?.itemId).toBe('food')
        f.clock.now += APPLE_HARVEST.regrowMs
        f.update()
        expect(f.resources.snapshot()[0]?.treeLog).toBeDefined()
        expect(f.resources.snapshot()[0]?.appleHarvest).toBeUndefined()
        expect(f.pick()).toEqual([])
    })

    it.each(['forest', 'pine'] as const)('rejects a %s tree', (profile) => {
        const f = fixture(profile)
        expect(f.resources.snapshot()[0]?.appleHarvest).toBeUndefined()
        expect(f.pick()).toEqual([])
    })
})

describe('real apple-tree food drops', () => {
    it.each([
        [0, true],
        [0.19999, true],
        [0.2, false],
        [0.99, false],
    ] as const)(
        'checks one 20 percent roll after accepted wood: %s',
        (roll, falls) => {
            const f = fixture('apple', 8, roll)
            expect(f.gather()[0]?.kind).toBe('notice')
            f.clock.now += 2_000
            expect(f.gather()[0]?.kind).toBe('notice')
            expect(f.random).not.toHaveBeenCalled()
            expect(f.actor.inventory).toEqual([])
            f.clock.now += 2_000
            expect(f.gather()[0]?.kind).toBe('resource_gather')
            expect(f.random).toHaveBeenCalledTimes(1)
            expect(f.actor.inventory.map((item) => item.itemId)).toEqual([
                'wood',
            ])
            expect(f.inventory.snapshotItems()).toHaveLength(falls ? 1 : 0)
            if (!falls) {
                return
            }
            const ground = required(f.inventory.snapshotItems()[0])
            expect(ground).toMatchObject({
                itemId: 'food',
                expiresAt: f.realNow() + 2 * 60 * 60_000,
            })
            f.clock.now += 2000
            expect(
                f.inventory.pickupItem(f.actor, ground.id, f.clock.now)[0]?.kind
            ).toBe('item_pickup')
            expect(f.actor.inventory).toContainEqual(f.dropped[0])
            expect(
                f.inventory.pickupItem(f.actor, ground.id, f.clock.now)
            ).toEqual([])
            expect(f.inventory.snapshotItems()).toEqual([])
        }
    )
    it.each(['forest', 'pine'] as const)(
        'never rolls for a %s tree',
        (profile) => {
            const f = fixture(profile)
            expect(f.gatherLog()[0]?.kind).toBe('resource_gather')
            expect(f.random).not.toHaveBeenCalled()
            expect(f.inventory.snapshotItems()).toEqual([])
        }
    )
})

describe('apple-tree state transitions', () => {
    it('rolls on the final cut but requires clearing the stump before a new forest tree can grow', () => {
        const f = fixture('apple', 1)
        f.gatherLog()
        expect(f.random).toHaveBeenCalledTimes(1)
        expect(f.resources.snapshot()[0]).toMatchObject({
            phase: 'stump',
            treeProfile: 'apple',
        })
        f.clock.now += 2000
        const plant = () =>
            f.resources.handle(
                f.actor,
                f.state,
                { type: 'plant_tree', position: f.node.position },
                f.clock.now,
                f.navigation
            )
        expect(plant()).toEqual([])
        f.resources.handle(
            f.actor,
            f.state,
            { type: 'gather', nodeId: f.node.id, operation: 'clear_stump' },
            f.clock.now,
            f.navigation
        )
        expect(f.random).toHaveBeenCalledTimes(1)
        f.clock.now += 2000
        expect(plant()[0]?.kind).toBe('tree_plant')
        const planted = required(
            f.resources.snapshot().find((node) => node.id !== f.node.id)
        )
        expect(planted).toMatchObject({
            phase: 'growing',
            treeProfile: 'forest',
            treeSize: 'adult',
        })
        f.clock.now += TREE_GROW_MS
        f.update()
        f.resources.gather(
            f.actor,
            f.state,
            planted.id,
            f.clock.now,
            f.navigation
        )
        expect(f.random).toHaveBeenCalledTimes(1)
    })
    it('plants ordinary forest trees on new soil, with no apple roll', () => {
        const f = fixture()
        f.actor.position = { x: 344, y: 384 }
        f.actor.inventory = [createItemInstance('sapling')]
        f.resources.handle(
            f.actor,
            f.state,
            { type: 'plant_tree', position: { x: 344, y: 344 } },
            f.clock.now,
            f.navigation
        )
        const planted = required(
            f.resources.snapshot().find((node) => node.id !== 'tree')
        )
        expect(planted).toMatchObject({
            treeProfile: 'forest',
            phase: 'growing',
        })
        f.clock.now += TREE_GROW_MS
        f.update()
        for (let index = 0; index < 3; index++) {
            expect(
                f.resources.gather(
                    f.actor,
                    f.state,
                    planted.id,
                    f.clock.now,
                    f.navigation
                )[0]?.kind
            ).toBe(index === 2 ? 'resource_gather' : 'notice')
            f.clock.now += 2_000
        }
        expect(f.random).not.toHaveBeenCalled()
    })
})

describe('rejected logging never rolls or creates food', () => {
    it.each([
        'dead',
        'offline',
        'retired',
        'energy',
        'broken',
        'full',
        'remote',
        'wall',
        'location',
        'cooldown',
        'stump',
    ] as const)('%s', (reason) => {
        const f = fixture('apple', reason === 'stump' ? 0 : 1)
        if (reason === 'dead') {
            f.actor.alive = false
        }
        if (reason === 'offline') {
            f.actor.tags.add('offline')
        }
        if (reason === 'retired') {
            f.actor.tags.add('state.retired')
        }
        if (reason === 'energy') {
            f.actor.energy = 0
        }
        if (reason === 'broken') {
            required(f.actor.equipment.weapon).durability = 0
        }
        if (reason === 'full') {
            f.actor.inventory = Array.from({ length: INVENTORY_CAPACITY }, () =>
                createItemInstance('stone')
            )
        }
        if (reason === 'remote') {
            f.actor.position = { x: 450, y: 450 }
        }
        if (reason === 'wall') {
            vi.spyOn(f.navigation, 'hasLineOfSight').mockReturnValue(false)
        }
        if (reason === 'location') {
            f.actor.locationId = 'map-1-1'
        }
        if (reason === 'cooldown') {
            f.state.gatherAllowedAt = 2000
        }
        expect(f.gather()).toEqual([])
        if (reason !== 'broken') {
            expect(f.pick()).toEqual([])
        } else {
            expect(f.pick()).toHaveLength(1)
        }
        expect(f.random).not.toHaveBeenCalled()
        expect(f.inventory.snapshotItems()).toEqual([])
    })
    it('does not reroll while the work cooldown is active', () => {
        const f = fixture()
        f.gatherLog()
        f.gather()
        expect(f.random).toHaveBeenCalledTimes(1)
        expect(f.inventory.snapshotItems()).toHaveLength(1)
    })
})

describe('shaking a standing apple tree', () => {
    it('drops identified fruit with a full bag, starts the shared regrowth deadline at the final shake', () => {
        const f = fixture('apple', 8, 0.99)
        delete f.actor.equipment.weapon
        f.actor.inventory = Array.from({ length: INVENTORY_CAPACITY }, () =>
            createItemInstance('stone')
        )
        const initialProgress = structuredClone(f.actor.progression)
        const shake = () =>
            f.resources.gather(
                f.actor,
                f.state,
                f.node.id,
                f.clock.now,
                f.navigation,
                'shake_apple_tree'
            )
        const view = () => required(f.resources.snapshot()[0])
        const first = required(shake()[0])
        expect(first).toMatchObject({
            kind: 'apple_shake',
            worldItemId: required(f.inventory.snapshotItems()[0]).id,
            itemInstanceId: required(f.dropped[0]).instanceId,
        })
        expect(shake()).toEqual([])
        expect(view()).toMatchObject({
            appleHarvest: { quantity: 2, readyAt: 0 },
            remaining: 8,
            phase: 'ready',
        })
        f.clock.now += APPLE_HARVEST.durationMs
        expect(shake()[0]?.kind).toBe('apple_shake')
        f.clock.now += APPLE_HARVEST.durationMs
        expect(shake()[0]?.kind).toBe('apple_shake')
        expect(f.dropped).toHaveLength(3)
        expect(f.actor.progression).toEqual(initialProgress)
        f.clock.now += APPLE_HARVEST.regrowMs - 1
        f.update()
        expect(shake()).toEqual([])
        f.clock.now++
        f.update()
        expect(view().appleHarvest).toEqual({ quantity: 3, readyAt: 0 })
    })

    it('shares the last apple with hand picking, while logging can still drop a separate apple', () => {
        const f = fixture('apple', 8, 0.99)
        const shake = () =>
            f.resources.gather(
                f.actor,
                f.state,
                f.node.id,
                f.clock.now,
                f.navigation,
                'shake_apple_tree'
            )
        expect(shake()[0]?.kind).toBe('apple_shake')
        f.clock.now += APPLE_HARVEST.durationMs
        expect(shake()[0]?.kind).toBe('apple_shake')
        f.clock.now += APPLE_HARVEST.durationMs
        expect(f.pick()[0]).toMatchObject({ amount: 1, itemId: 'food' })
        f.clock.now += APPLE_HARVEST.durationMs
        expect(shake()).toEqual([])
        f.random.mockReturnValue(0)
        f.gatherLog()
        expect(f.dropped).toHaveLength(3)
        expect(shake()).toEqual([])
    })
})
