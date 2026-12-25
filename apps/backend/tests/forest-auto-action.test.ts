import {
    type AdventureClientMessage,
    ARTISAN_STARS,
    INVENTORY_CAPACITY,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import {
    cancelCharacterControl,
    snapshotControl,
} from '../src/game/characterControl'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { plantingPreview } from '../src/game/plantingPreview'
import type { GameRoom } from '../src/game/room'
import { createScenarioRun } from '../src/game/scenarioState'
import { gatherScenario } from '../src/game/scenarioWork'
import { forestAutoActionFixture as fixture } from './forestAutoActionFixture'

describe('forest automatic work through shared simulation', () => {
    it('gives the first strike immediately, respects the boundary and stops before the stump', () => {
        const f = fixture()
        expect(f.start()).toBe(true)
        f.tick(0)
        expect(f.actor.equipment.weapon?.durability).toBe(999)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(0)
        f.tick(1999)
        expect(f.actor.equipment.weapon?.durability).toBe(999)
        f.tick(2000)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(0)
        f.tick(4000)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(1)
        for (const now of [6000, 8000, 10000]) {
            f.tick(now)
        }
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(2)
        expect(countInventoryItem(f.actor.inventory, 'brushwood')).toBe(1)
        expect(f.read()?.phase).toBe('stump')
        expect(snapshotControl(f.actor).mode).toBe('none')
        f.tick(12000)
        expect(f.read()?.phase).toBe('stump')
        expect(
            f.start(
                {
                    kind: 'gather',
                    nodeId: 'selected',
                    operation: 'clear_stump',
                },
                12000
            )
        ).toBe(true)
        f.tick(12000)
        expect(f.read()?.phase).toBe('removed')
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(3)
    })
    it('releases the work movement lock on cancel without resetting cooldown', () => {
        const f = fixture(8)
        f.start()
        f.tick(0)
        expect(f.actor.isActionLocked(1)).toBe(true)
        cancelCharacterControl(f.actor)
        expect(f.actor.isActionLocked(1)).toBe(false)
        f.actor.setMoveInput({ x: 1, y: 0 })
        const x = f.actor.position.x
        advanceCharacter({
            character: f.actor,
            navigation: f.navigation,
            now: 10,
            deltaMs: 10,
        })
        expect(f.actor.position.x).toBeGreaterThan(x)
        expect(f.start(undefined, 100)).toBe(true)
        f.tick(100)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(0)
        expect(f.actor.equipment.weapon?.durability).toBe(999)
        f.tick(2000)
        f.tick(4000)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(1)
    })
    it.each([
        'damage',
        'equipment',
        'stun',
        'location',
        'offline',
        'death',
    ] as const)('interrupts on %s and never resumes', (reason) => {
        const f = fixture(8)
        f.start()
        f.tick(0)
        if (reason === 'damage') {
            f.actor.applyDamage(1, 100)
        }
        if (reason === 'equipment') {
            f.actor.equipment.weapon = createItemInstance('axe')
        }
        if (reason === 'stun') {
            f.actor.stunUntil = 5000
        }
        if (reason === 'location') {
            f.actor.locationId = 'map-2-1'
        }
        if (reason === 'offline') {
            f.actor.tags.add('offline')
        }
        if (reason === 'death') {
            f.actor.applyDamage(f.actor.hp, 100)
        }
        f.tick(100)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(f.actor.isActionLocked(100)).toBe(false)
        f.actor.stunUntil = 0
        f.actor.tags.delete('offline')
        f.actor.locationId = 'map-2-2'
        f.tick(5000)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(0)
    })
    it('does not treat ordinary tool wear as an equipment change', () => {
        const f = fixture(8)
        f.start()
        f.tick(0)
        f.tick(2000)
        f.tick(4000)
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBe(1)
        expect(snapshotControl(f.actor).mode).toBe('action')
    })
})

describe('natural recovery during tree work', () => {
    it('delays recovery, then uses the slow rate through a cancelled swing before returning to idle', () => {
        const f = fixture(8)
        f.actor.energy = 60
        f.start()
        f.tick(0)
        const spent = f.actor.energy
        cancelCharacterControl(f.actor)
        advanceCharacter({
            character: f.actor,
            navigation: f.navigation,
            now: 3000,
            deltaMs: 3000,
        })
        expect(f.actor.energy).toBeCloseTo(spent + 9)
        expect(snapshotControl(f.actor).mode).toBe('none')
    })
    it('keeps the recovery delay across travel but clears the swing and exempts free branch work', () => {
        const tree = fixture(8)
        tree.actor.energy = 60
        tree.start()
        tree.tick(0)
        const spent = tree.actor.energy
        tree.actor.locationId = 'map-2-1'
        advanceCharacter({
            character: tree.actor,
            navigation: tree.navigation,
            now: 1000,
            deltaMs: 1000,
        })
        expect(tree.actor.energy).toBeCloseTo(spent)
        tree.actor.applyRegen(500, false, true, 1500)
        expect(tree.actor.energy).toBeCloseTo(spent + 3)

        const branch = fixture(1, 'branches')
        branch.actor.energy = 60
        branch.start()
        branch.tick(0)
        advanceCharacter({
            character: branch.actor,
            navigation: branch.navigation,
            now: 500,
            deltaMs: 500,
        })
        expect(branch.actor.energy).toBeCloseTo(63)
    })

    it('rejects an unaffordable maximum and does not keep an unauthorized order waiting', () => {
        const limited = fixture(8)
        limited.actor.config.resources.maxEnergy = 14
        limited.actor.energy = 14
        expect(limited.start()).toBe(false)
        expect(limited.read()?.remaining).toBe(8)

        const refused = fixture(8)
        refused.actor.energy = 0
        refused.service.setWorkPermission(() => false)
        expect(refused.start()).toBe(true)
        refused.tick(0)
        expect(snapshotControl(refused.actor).mode).toBe('none')
        advanceCharacter({
            character: refused.actor,
            navigation: refused.navigation,
            now: 1000,
            deltaMs: 1000,
        })
        expect(refused.actor.energy).toBeCloseTo(6)
        expect(refused.actor.equipment.weapon?.durability).toBe(1000)
    })
})

describe('automatic work approach, tool and resource limits', () => {
    it('stops on breakage of the actual bag tool, without drawing another one', () => {
        const f = fixture()
        const sword = createItemInstance('old_sword')
        const axe = createItemInstance('axe')
        const spare = createItemInstance('axe')
        sword.durability = 0
        axe.durability = 1
        f.actor.equipment.weapon = sword
        f.actor.progression.constellations.opened.add(ARTISAN_STARS.root)
        f.actor.inventory.push(axe, spare)
        expect(f.start()).toBe(true)
        f.tick(0)
        expect(axe.durability).toBe(0)
        expect(snapshotControl(f.actor).mode).toBe('none')
        f.tick(2000)
        expect(spare.durability).toBe(1000)
        expect(f.actor.equipment.weapon).toBe(sword)
    })
    it('approaches only the selected source using ordinary movement', () => {
        const f = fixture()
        f.actor.position = { x: 184, y: 320 }
        expect(f.start()).toBe(true)
        for (let now = 0; now <= 7000; now += 50) {
            f.tick(now)
            advanceCharacter({
                character: f.actor,
                navigation: f.navigation,
                now,
                deltaMs: 50,
            })
        }
        expect(countInventoryItem(f.actor.inventory, 'wood')).toBeGreaterThan(0)
        expect(f.actor.position.y).toBeLessThan(320)
    })
    it('rejects a full bag, then waits at the same tree on exhaustion and resumes without another click', () => {
        const f = fixture()
        f.actor.inventory = Array.from({ length: INVENTORY_CAPACITY }, () =>
            createItemInstance('stone')
        )
        const energy = f.actor.energy
        expect(f.start()).toBe(false)
        expect(f.actor.energy).toBe(energy)
        expect(f.read()?.remaining).toBe(2)
        f.actor.inventory = []
        f.actor.energy = 15
        expect(f.start()).toBe(true)
        f.tick(0)
        advanceCharacter({
            character: f.actor,
            navigation: f.navigation,
            now: 2000,
            deltaMs: 2000,
        })
        f.tick(2000)
        expect(f.read()?.remaining).toBe(2)
        expect(f.actor.energy).toBeCloseTo(3)
        expect(snapshotControl(f.actor)).toMatchObject({
            mode: 'action',
            waiting: 'resources',
            targetId: 'selected',
        })
        expect(f.actor.equipment.weapon?.durability).toBe(999)
        for (let now = 2050; now <= 6100; now += 50) {
            f.tick(now)
            advanceCharacter({
                character: f.actor,
                navigation: f.navigation,
                now,
                deltaMs: 50,
            })
        }
        expect(f.actor.equipment.weapon?.durability).toBe(998)
        expect(f.actor.energy).toBeLessThan(1)
        expect(f.read()?.remaining).toBe(2)
    })
})

it('waits between lumber strikes and only advances a scenario after receiving wood', () => {
    const f = fixture()
    const room = {
        ...f.world,
        scenarioEnvironment: () => ({ chests: [], items: [] }),
        requestAdventure: (
            actor: GameCharacter,
            command: AdventureClientMessage,
            now: number
        ) => f.service.handleResult(actor, command, [], f.navigation, now),
    } as unknown as GameRoom
    const step = {
        id: 'cut',
        kind: 'gather',
        resource: 'wood',
        amount: 1,
    } as const
    const run = createScenarioRun(
        f.actor,
        f.actor.id,
        {
            id: 'cut-one-log',
            name: 'Cut one log',
            main: [step],
            repeat: 1,
            sequences: [],
            reactions: [],
        },
        0
    )
    const tick = (now: number) =>
        gatherScenario(f.actor, run, room, step, now).state
    expect(tick(0)).toBe('progress')
    expect(tick(1000)).toBe('waiting')
    expect(tick(2000)).toBe('progress')
    expect(tick(3999)).toBe('waiting')
    expect(run.step.progress).toBe(0)
    expect(tick(4000)).toBe('done')
    expect(run.step.progress).toBe(1)
    expect(f.actor.equipment.weapon?.durability).toBe(997)
})

it('keeps a scenario lumber step waiting at a valid target with no energy', () => {
    const f = fixture()
    f.actor.energy = 0
    const room = {
        ...f.world,
        scenarioEnvironment: () => ({ chests: [], items: [] }),
        requestAdventure: (
            actor: GameCharacter,
            command: AdventureClientMessage,
            now: number
        ) => f.service.handleResult(actor, command, [], f.navigation, now),
    } as unknown as GameRoom
    const step = {
        id: 'cut',
        kind: 'gather',
        resource: 'wood',
        amount: 1,
    } as const
    const run = createScenarioRun(
        f.actor,
        f.actor.id,
        {
            id: 'forest-scenario',
            name: 'Forest scenario',
            main: [step],
            repeat: 1,
            sequences: [],
            reactions: [],
        },
        0
    )
    expect(gatherScenario(f.actor, run, room, step, 0).state).toBe('waiting')
    for (let now = 50; now <= 5100; now += 50) {
        gatherScenario(f.actor, run, room, step, now)
        advanceCharacter({
            character: f.actor,
            navigation: f.navigation,
            now,
            deltaMs: 50,
        })
    }
    expect(run.step.targetId).toBe('selected')
    expect(run.step.progress).toBe(0)
    expect(f.actor.equipment.weapon?.durability).toBe(999)
    expect(f.actor.energy).toBeLessThan(1)
    f.service.setWorkPermission(() => false)
    expect(gatherScenario(f.actor, run, room, step, 7100).state).toBe('blocked')
})

describe('planting previews and one-shot approach', () => {
    it('normalizes private previews and limits the sliding window to ten per second', () => {
        const f = fixture()
        for (let i = 0; i < 10; i++) {
            const answer = plantingPreview(
                f.actor,
                {
                    type: 'plant_tree_preview',
                    requestId: String(i),
                    position: { x: 315, y: 316 },
                },
                f.service,
                f.navigation,
                i
            )
            expect(answer?.requestId).toBe(String(i))
            expect(answer?.position).toEqual({ x: 312, y: 312 })
            expect(answer?.available).toBe(true)
        }
        expect(
            plantingPreview(
                f.actor,
                {
                    type: 'plant_tree_preview',
                    requestId: 'blocked',
                    position: { x: 312, y: 312 },
                },
                f.service,
                f.navigation,
                999
            )
        ).toBeUndefined()
        expect(
            plantingPreview(
                f.actor,
                {
                    type: 'plant_tree_preview',
                    requestId: 'next',
                    position: { x: 312, y: 312 },
                },
                f.service,
                f.navigation,
                1000
            )?.available
        ).toBe(true)
    })
})

describe('one-shot planting approach', () => {
    it('walks out of the future trunk and spends exactly once after arrival', () => {
        const f = fixture()
        f.actor.position = { x: 312, y: 312 }
        f.actor.inventory = [
            createItemInstance('sapling'),
            createItemInstance('sapling'),
        ]
        const energy = f.actor.energy
        const action = {
            kind: 'plant_tree',
            position: { x: 312, y: 312 },
        } as const
        expect(f.start(action)).toBe(true)
        // Repeated confirmation replaces the same unexecuted intention, never charges twice.
        expect(f.start(action)).toBe(true)
        expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(2)
        for (let now = 0; now <= 2000; now += 50) {
            f.tick(now)
            if (
                f.service
                    .resourceSnapshot('map-2-2')
                    .some((node) => node.phase === 'growing')
            ) {
                break
            }
            advanceCharacter({
                character: f.actor,
                navigation: f.navigation,
                now,
                deltaMs: 50,
            })
        }
        expect(
            f.service
                .resourceSnapshot('map-2-2')
                .filter((node) => node.phase === 'growing'),
            JSON.stringify({
                position: f.actor.position,
                control: snapshotControl(f.actor),
                notice: f.service.snapshot(
                    f.actor.id,
                    f.actor.locationId,
                    f.actor
                ).notice,
            })
        ).toHaveLength(1)
        expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(1)
        expect(f.actor.energy).toBe(energy - 5)
        expect(snapshotControl(f.actor).mode).toBe('none')
    })
    it('cancels a distant approach without costs and times out without progress', () => {
        const f = fixture()
        f.actor.inventory = [
            createItemInstance('sapling'),
            createItemInstance('sapling'),
        ]
        const action = {
            kind: 'plant_tree',
            position: { x: 440, y: 440 },
        } as const
        f.start(action)
        f.tick(0)
        expect(f.actor.hasPath()).toBe(true)
        cancelCharacterControl(f.actor)
        expect(f.actor.hasPath()).toBe(false)
        expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(2)
        f.start(action)
        f.tick(0)
        f.tick(10_000)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(2)
    })
    it('rechecks a plot changed while walking and preserves the sapling', () => {
        const f = fixture()
        f.actor.inventory = [createItemInstance('sapling')]
        f.start({ kind: 'plant_tree', position: { x: 440, y: 440 } })
        f.tick(0)
        const other = new GameCharacter({
            id: 'other',
            nickname: 'Other',
            archetype: 'human',
            controllerKind: 'scripted',
            spawnPosition: { x: 440, y: 440 },
        })
        f.service.update(100, () => f.navigation, [f.actor, other])
        f.tick(100)
        expect(snapshotControl(f.actor).mode).toBe('none')
        expect(countInventoryItem(f.actor.inventory, 'sapling')).toBe(1)
    })
})
