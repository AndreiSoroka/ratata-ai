import {
    type AdventureResourceNode,
    itemDurability,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureResources } from '../src/game/adventureResources'
import { GameCharacter } from '../src/game/character'
import { TREE_GROW_MS } from '../src/game/harvestResources'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { fixture } from './harvestTestHelpers'

it('clears a stump with an axe, frees its whole footprint and replants using a fresh identity', () => {
    const f = fixture('tree', 1)
    for (let index = 0; index < 3; index++) {
        f.gather()
        f.clock.now += 2_000
    }
    const clear = () =>
        f.resources.handle(
            f.actor,
            f.state,
            { type: 'gather', nodeId: f.node.id, operation: 'clear_stump' },
            f.clock.now,
            f.navigation
        )
    f.actor.equipment.weapon = createItemInstance('old_sword')
    expect(clear()).toEqual([])
    expect(f.resources.snapshot()[0]?.phase).toBe('stump')
    f.actor.equipment.weapon = createItemInstance('axe')
    const energy = f.actor.energy
    expect(clear()[0]?.kind).toBe('resource_gather')
    expect(f.actor.energy).toBe(energy - 5)
    expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(2)
    expect(f.resources.snapshot()[0]).toMatchObject({
        phase: 'removed',
        remaining: 0,
    })
    expect(f.navigation.isSolidTile({ x: 11, y: 11 })).toBe(false)
    f.clock.now += 2000
    expect(
        f.resources.handle(
            f.actor,
            f.state,
            { type: 'plant_tree', position: f.node.position },
            f.clock.now,
            f.navigation
        )[0]?.kind
    ).toBe('tree_plant')
    const planted = f.resources.snapshot().find((node) => node.id !== f.node.id)
    expect(planted).toMatchObject({
        phase: 'growing',
        treeSize: 'adult',
        treeProfile: 'forest',
    })
    expect(planted?.id).not.toBe(f.node.id)
    const energyAfterPlanting = f.actor.energy
    f.actor.applyRegen(1000, false, true, f.clock.now + 1000)
    expect(f.actor.energy).toBe(energyAfterPlanting)
    f.clock.now += 2000
    f.actor.equipment.weapon = createItemInstance('old_sword')
    const energyBeforeCut = f.actor.energy
    expect(
        f.resources.handle(
            f.actor,
            f.state,
            {
                type: 'gather',
                nodeId: planted?.id ?? '',
                operation: 'cut_sapling',
            },
            f.clock.now,
            f.navigation
        )[0]?.kind
    ).toBe('notice')
    expect(f.actor.energy).toBe(energyBeforeCut - 10)
    expect(
        f.resources.snapshot().find((node) => node.id === planted?.id)?.phase
    ).toBe('removed')
    f.clock.now += TREE_GROW_MS
    f.update()
    expect(
        f.resources.snapshot().find((node) => node.id === planted?.id)?.phase
    ).toBe('removed')
})
it('fells an adult after two yields, shortens it after four, and retains moss until depletion', () => {
    const f = fixture()
    const swing = () => {
        f.actor.energy = 100
        const events = f.gather()
        f.clock.now += 2_000
        return events.find((event) => event.kind === 'tree_chop')
    }
    for (let index = 0; index < 5; index++) {
        swing()
    }
    expect(f.resources.snapshot()[0]?.treeLog).toBeUndefined()
    expect(f.navigation.isSolidTile({ x: 10, y: 10 })).toBe(true)
    const fellAt = f.clock.now
    swing()
    expect(f.resources.snapshot()[0]).toMatchObject({
        phase: 'ready',
        remaining: 6,
        treeLog: { length: 'long', mossy: false },
    })
    expect(f.navigation.isSolidTile({ x: 10, y: 10 })).toBe(false)
    expect(f.navigation.isSolidTile({ x: 11, y: 11 })).toBe(true)

    const lastStrike = fellAt + 5 * 60_000 - 1
    f.clock.now = lastStrike
    expect(swing()).toMatchObject({
        amount: 0,
        treeChop: { logLength: 'long' },
    })
    f.clock.now = lastStrike + 5 * 60_000 - 1
    f.update()
    expect(f.resources.snapshot()[0]?.treeLog?.mossy).toBe(false)
    f.clock.now += 1
    expect(swing()).toMatchObject({
        amount: 0,
        treeChop: { logLength: 'long' },
    })
    expect(f.resources.snapshot()[0]?.treeLog).toEqual({
        length: 'long',
        mossy: true,
    })

    for (let index = 0; index < 4; index++) {
        swing()
    }
    expect(f.resources.snapshot()[0]).toMatchObject({
        phase: 'ready',
        remaining: 4,
        treeLog: { length: 'short', mossy: true },
    })
    for (let index = 0; index < 12; index++) {
        swing()
    }
    const stump = f.resources.snapshot()[0]
    expect(stump).toMatchObject({ id: f.node.id, phase: 'stump', remaining: 0 })
    expect(stump?.treeLog).toBeUndefined()
    expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(8)
    expect(countInventoryItem(f.actor.inventory, 'brushwood')).toBe(1)
    expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(2)
    expect(f.gather()).toEqual([])
})

it('small trees give two wood and one brushwood, then leave a stump', () => {
    const f = fixture('tree', 2)
    const small = { ...f.node, treeSize: 'small' as const }
    const resources = new AdventureResources([small])
    resources.update(0, () => f.navigation, [f.actor])
    for (let index = 0; index < 6; index++) {
        resources.handle(
            f.actor,
            f.state,
            { type: 'gather', nodeId: small.id },
            index * 2000,
            f.navigation
        )
    }
    const stump = resources.snapshot()[0]
    expect(stump).toMatchObject({
        phase: 'stump',
        treeSize: 'small',
        remaining: 0,
    })
    expect(stump?.treeLog).toBeUndefined()
    expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(2)
    expect(countInventoryItem(f.actor.inventory, 'brushwood')).toBe(1)
    expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(0)
})
it.each([
    [undefined, 800, 1, undefined],
    ['axe', 400, 1, 999],
    ['old_sword', 600, 2, 39],
] as const)(
    'collects two bush units with %s, applying the shared cost and cooldown',
    (itemId, interval, energy, durability) => {
        const f = fixture()
        const node: AdventureResourceNode = {
            ...f.node,
            source: 'bush',
            kind: 'brushwood',
            remaining: 2,
        }
        const resources = new AdventureResources([node])
        resources.update(0, () => f.navigation, [f.actor])
        if (itemId === undefined) {
            delete f.actor.equipment.weapon
        } else {
            f.actor.equipment.weapon = createItemInstance(itemId)
        }
        const before = f.actor.energy
        const gather = (now: number) =>
            resources.handle(
                f.actor,
                f.state,
                { type: 'gather', nodeId: node.id },
                now,
                f.navigation
            )
        expect(gather(0)[0]?.kind).toBe('resource_gather')
        expect(f.actor.energy).toBe(before - energy)
        if (f.actor.equipment.weapon !== undefined) {
            expect(itemDurability(f.actor.equipment.weapon)).toBe(durability)
        }
        expect(gather(interval - 1)).toEqual([])
        expect(gather(interval)[0]?.kind).toBe('resource_gather')
        expect(resources.snapshot()[0]?.phase).toBe('removed')
        expect(countInventoryItem(f.actor.inventory, 'brushwood')).toBe(2)
        expect(
            f.actor.inventory.filter((item) => item.itemId === 'brushwood')
        ).toHaveLength(1)
        expect(gather(interval * 2)).toEqual([])
    }
)
it('collects dry branches without tool or energy and does not regrow them', () => {
    const f = fixture()
    const node: AdventureResourceNode = {
        ...f.node,
        source: 'branches',
        kind: 'brushwood',
        remaining: 1,
    }
    delete node.collisionBounds
    const resources = new AdventureResources([node])
    f.actor.energy = 0
    delete f.actor.equipment.weapon
    resources.update(0, () => f.navigation, [f.actor])
    expect(
        resources.handle(
            f.actor,
            f.state,
            { type: 'gather', nodeId: node.id },
            0,
            f.navigation
        )[0]?.kind
    ).toBe('resource_gather')
    expect(f.actor.energy).toBe(0)
    expect(f.state.gatherAllowedAt).toBe(800)
    resources.update(TREE_GROW_MS * 100, () => f.navigation, [f.actor])
    expect(resources.snapshot()[0]?.phase).toBe('removed')
})
it('preview permits leaving a future trunk and rejects other occupants', () => {
    const f = fixture()
    f.actor.position = { x: 328, y: 328 }
    const result = f.resources.previewPlant(
        f.actor,
        f.actor.position,
        f.navigation
    )
    expect(result.available).toBe(true)
    expect(result.approach).toBeDefined()
    f.resources.update(0, () => f.navigation, [
        f.actor,
        new GameCharacter({
            id: 'other',
            nickname: 'Other',
            archetype: 'human',
            controllerKind: 'scripted',
            spawnPosition: f.actor.position,
        }),
    ])
    expect(
        f.resources.previewPlant(f.actor, f.actor.position, f.navigation)
            .available
    ).toBe(false)
})
