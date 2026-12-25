import {
    ARTISAN_MINING_STARS,
    ARTISAN_STARS,
    INVENTORY_CAPACITY,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import { snapshotControl } from '../src/game/characterControl'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { forestAutoActionFixture } from './forestAutoActionFixture'
import { fixture, weapon } from './harvestTestHelpers'

it.each([
    [[], 4, 15],
    [[ARTISAN_MINING_STARS.hand], 3, 15],
    [[ARTISAN_MINING_STARS.hand, ARTISAN_MINING_STARS.economy], 3, 10.5],
    [
        [
            ARTISAN_MINING_STARS.hand,
            ARTISAN_MINING_STARS.economy,
            ARTISAN_MINING_STARS.twoStrikes,
        ],
        2,
        10.5,
    ],
] as const)(
    'uses the mining stars %j to yield one stone in %i hits at %d energy',
    (stars, strikes, cost) => {
        const f = fixture('stone', 2)
        const opened = f.actor.progression.constellations.opened
        opened.add(ARTISAN_STARS.root)
        for (const star of stars) {
            opened.add(star)
        }
        f.actor.energy = cost * strikes
        for (let index = 1; index <= strikes; index++) {
            const events = f.gather()
            const stone = index === strikes ? 1 : 0
            expect(
                events.find(({ kind }) => kind === 'stone_mine')?.amount
            ).toBe(stone)
            expect(countInventoryItem(f.actor.inventory, 'stone')).toBe(stone)
            expect(f.resources.snapshot()[0]?.remaining).toBe(2 - stone)
            f.clock.now += 2_000
        }
        expect(f.actor.energy).toBe(0)
        expect(weapon(f.actor).durability).toBe(1_000 - strikes)
    }
)

it('shares exact effort between different miners and delivers the stone only to the finisher', () => {
    const f = fixture('stone', 1)
    const expert = new GameCharacter({
        id: 'expert',
        nickname: 'Expert',
        archetype: 'human',
        controllerKind: 'scripted',
        spawnPosition: f.actor.position,
    })
    expert.equipment.weapon = createItemInstance('pickaxe')
    expert.progression.constellations.opened.add(ARTISAN_STARS.root)
    for (const star of Object.values(ARTISAN_MINING_STARS)) {
        expert.progression.constellations.opened.add(star)
    }
    f.gather()
    f.clock.now = 2_000
    f.gather()
    expect(countInventoryItem(f.actor.inventory, 'stone')).toBe(0)
    expect(
        f.resources.handle(
            expert,
            createAdventureState(),
            { type: 'gather', nodeId: f.node.id },
            f.clock.now,
            f.navigation
        )
    ).toContainEqual(
        expect.objectContaining({
            kind: 'resource_gather',
            actorId: expert.id,
            itemId: 'stone',
        })
    )
    expect(countInventoryItem(expert.inventory, 'stone')).toBe(1)
    expect(f.resources.snapshot()[0]).toMatchObject({
        phase: 'depleted',
        remaining: 0,
    })
    expect(
        f.actor.progression.constellations.opened.has(ARTISAN_STARS.root)
    ).toBe(false)
})

it('preserves partial effort when the pickaxe breaks and rejects a full bag without charging', () => {
    const f = fixture('stone', 1)
    weapon(f.actor).durability = 1
    f.gather()
    expect(weapon(f.actor).durability).toBe(0)
    f.clock.now = 2_000
    const energy = f.actor.energy
    expect(f.gather()).toEqual([])
    expect(f.actor.energy).toBe(energy)
    f.actor.equipment.weapon = createItemInstance('pickaxe')
    f.actor.inventory = Array.from({ length: INVENTORY_CAPACITY }, () =>
        createItemInstance('food')
    )
    expect(f.gather()).toEqual([])
    expect(f.actor.energy).toBe(energy)
    expect(weapon(f.actor).durability).toBe(1_000)
    f.actor.inventory.pop()
    for (const now of [2_000, 4_000, 6_000]) {
        f.clock.now = now
        f.gather()
    }
    expect(countInventoryItem(f.actor.inventory, 'stone')).toBe(1)
    expect(weapon(f.actor).durability).toBe(997)
})

it('waits at mining recovery rate and completes automatic mining on the same source', () => {
    const f = forestAutoActionFixture(1, 'stone')
    f.actor.energy = 0
    expect(f.start()).toBe(true)
    f.tick(0)
    expect(snapshotControl(f.actor)).toMatchObject({
        targetId: 'selected',
        waiting: 'resources',
    })
    let now = 0
    const advanceTo = (end: number) => {
        while (now < end) {
            now += 50
            advanceCharacter({
                character: f.actor,
                navigation: f.navigation,
                now,
                deltaMs: 50,
            })
            f.tick(now)
        }
    }
    advanceTo(4_500)
    expect(f.actor.energy).toBeCloseTo(13.5)
    expect(weapon(f.actor).durability).toBe(1_000)
    advanceTo(5_000)
    expect(weapon(f.actor).durability).toBe(999)
    advanceTo(6_000)
    expect(f.actor.energy).toBeCloseTo(0)
    advanceTo(22_950)
    expect(countInventoryItem(f.actor.inventory, 'stone')).toBe(0)
    expect(weapon(f.actor).durability).toBe(997)
    advanceTo(23_000)
    expect(countInventoryItem(f.actor.inventory, 'stone')).toBe(1)
    expect(weapon(f.actor).durability).toBe(996)
    expect(snapshotControl(f.actor).mode).toBe('none')
    expect(f.read()?.phase).toBe('depleted')
})
