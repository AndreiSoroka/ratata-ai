import {
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    HERB_ITEM_IDS,
    type HerbKind,
    INVENTORY_CAPACITY,
    type Vector2,
} from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import type { TileCoordinate } from '../src/game/navigation'
import { initializeNpcProgression } from '../src/game/npcProgression'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { economyWorkerFixture, source } from './workerEconomyFixture'

const timberId = 'timber'
const healingId = 'medicinal'
const detourPlant = { x: 120, y: 136 }

describe('Danila gathers medicinal herbs on a timber trip', () => {
    it('takes the short detour, leaves other plants and then reaches the same tree', () => {
        const test = trip([
            herb('healing', detourPlant),
            herb('common', { x: 100, y: 72 }),
            herb('poisonous', { x: 112, y: 88 }),
            herb('magical', { x: 144, y: 72 }),
        ])

        waitForDetour(test)
        expect(test.remaining(healingId)).toBe(1)
        advanceUntil(test, () => test.remaining(healingId) === 0)
        expect(carriedHerbs(test)).toBe(2)
        expect(test.worker.progression.herbPractice.healing).toBe(5)
        expect(test.remaining(timberId)).toBe(1)
        expect(test.remaining('common')).toBe(1)
        expect(test.remaining('poisonous')).toBe(1)
        expect(test.remaining('magical')).toBe(1)

        advanceUntil(test, () => test.remaining(timberId) === 0, 15_000)
        expect(gathered(test).slice(0, 2)).toEqual([healingId, timberId])
    })

    it('checks for a plant on the return leg as well as on the way to the tree', () => {
        const test = trip([
            {
                ...herb('healing', detourPlant),
                phase: 'depleted',
                remaining: 0,
                readyAt: 4_000,
            },
        ])

        advanceUntil(test, () => test.remaining(timberId) === 0, 15_000)
        expect(gathered(test)).not.toContain(healingId)
        advanceUntil(test, () => gathered(test).includes(healingId))
        expect(carriedHerbs(test)).toBe(2)
        expect(test.remaining(healingId)).toBe(0)
    })

    it('chooses the nearer medicinal plant when both are reachable', () => {
        const fartherId = 'farther-medicinal'
        const test = trip([
            { ...herb('healing', { x: 112, y: 136 }), id: fartherId },
            herb('healing', { x: 88, y: 136 }),
        ])

        advanceUntil(test, () => gathered(test).length > 0)

        expect(gathered(test)[0]).toBe(healingId)
        expect(test.remaining(fartherId)).toBe(1)
    })

    it('never starts a route just because a medicinal plant is close while resting', () => {
        const test = trip([herb('healing', { x: 88, y: 72 })])
        test.stockTo('wood', Math.ceil(test.row('wood').capacity * 0.8))
        test.run(5_000)

        expect(test.remaining(healingId)).toBe(1)
        expect(gathered(test)).toEqual([])
        expect(readWorkerActivity(test.worker)?.reason).toBe('stock_sufficient')
    })
})

describe('Danila abandons unsafe or unavailable plants', () => {
    it('does not detour when a visible hostile is present before departure', () => {
        const test = trip([herb('healing', detourPlant)])
        addThreat(test)
        test.run(2_000)

        expect(readWorkerActivity(test.worker)?.reason).toBe('threat')
        expect(test.remaining(healingId)).toBe(1)
        expect(gathered(test)).not.toContain(healingId)
    })

    it('drops the herb goal before collecting when a hostile becomes visible during the detour', () => {
        const test = trip([herb('healing', detourPlant)])
        waitForDetour(test)
        addThreat(test)
        advanceUntil(
            test,
            () => readWorkerActivity(test.worker)?.reason === 'threat'
        )

        expect(test.remaining(healingId)).toBe(1)
        expect(gathered(test)).not.toContain(healingId)
        expect(carriedHerbs(test)).toBe(0)
    })

    it.each([
        {
            reason: 'line of sight is blocked',
            position: detourPlant,
            walls: Array.from({ length: 24 }, (_, x) => ({ x, y: 6 })),
        },
        {
            reason: 'the reachable gathering spot is too far off the route',
            position: { x: 120, y: 168 },
            walls: [],
        },
    ])('keeps going to the tree if $reason', ({ position, walls }) => {
        const test = trip([herb('healing', position)], walls)
        advanceUntil(test, () => test.remaining(timberId) === 0, 15_000)

        expect(test.remaining(healingId)).toBe(1)
        expect(gathered(test)).not.toContain(healingId)
    })

    it('leaves the herb untouched when the bag cannot fit the yield', () => {
        const test = trip([herb('healing', detourPlant)])
        test.worker.inventory.push(
            ...Array.from({ length: INVENTORY_CAPACITY }, () =>
                createItemInstance('bone')
            )
        )
        test.run(4_000)

        expect(test.remaining(healingId)).toBe(1)
        expect(carriedHerbs(test)).toBe(0)
        expect(gathered(test)).not.toContain(healingId)
    })

    it('resumes the tree route if another character gathers the plant first', () => {
        const test = trip([herb('healing', detourPlant)])
        waitForDetour(test)
        const player = new GameCharacter({
            id: 'other-herbalist',
            nickname: 'Другой травник',
            archetype: 'human',
            controllerKind: 'network_player',
            faction: 'peaceful',
            spawnPosition: detourPlant,
        })
        const result = test.service.handleResult(
            player,
            { type: 'gather', nodeId: healingId },
            [player],
            test.navigation,
            test.now()
        )
        expect(result.accepted).toBe(true)

        advanceUntil(test, () => test.remaining(timberId) === 0, 15_000)
        expect(test.remaining(healingId)).toBe(0)
        expect(gathered(test)).not.toContain(healingId)
        expect(carriedHerbs(test)).toBe(0)
        expect(
            countInventoryItem(player.inventory, HERB_ITEM_IDS.healing)
        ).toBe(1)
    })
})

function trip(
    herbs: AdventureResourceNode[],
    walls: readonly TileCoordinate[] = []
) {
    const test = economyWorkerFixture(
        [
            { ...source('tree', { x: 248, y: 72 }, timberId), remaining: 1 },
            ...herbs,
        ],
        { harvestRandom: () => 0, walls }
    )
    initializeNpcProgression(test.worker)
    return test
}

type Trip = ReturnType<typeof trip>

function herb(kind: HerbKind, position: Vector2): AdventureResourceNode {
    return {
        id: kind === 'healing' ? healingId : kind,
        kind: 'herbs',
        herbKind: kind,
        locationId: CENTER_LOCATION_ID,
        phase: 'ready',
        remaining: 1,
        position,
    }
}

function carriedHerbs(test: Trip): number {
    return countInventoryItem(test.worker.inventory, HERB_ITEM_IDS.healing)
}

function gathered(test: Trip): string[] {
    return test.commands.flatMap((message) =>
        message.type === 'gather' ? [message.nodeId] : []
    )
}

function waitForDetour(test: Trip): void {
    advanceUntil(test, () => (test.worker.path.at(-1)?.y ?? 0) >= 88)
}

function addThreat(test: Trip): void {
    const { x, y } = test.worker.position
    test.characters.push(
        new GameCharacter({
            id: 'hostile',
            nickname: 'Скелет',
            archetype: 'skeleton',
            controllerKind: 'scripted',
            faction: 'monsters',
            spawnPosition: { x: x + 32, y },
        })
    )
}

function advanceUntil(
    test: Trip,
    reached: () => boolean,
    timeoutMs = 5_000
): void {
    const deadline = test.now() + timeoutMs
    while (!reached() && test.now() < deadline) {
        test.run(100)
    }
    expect(reached()).toBe(true)
}
