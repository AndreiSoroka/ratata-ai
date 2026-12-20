import {
    type AdventureResourceNode,
    APPLE_HARVEST,
    CENTER_LOCATION_ID,
    INVENTORY_CAPACITY,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { applyNpcCompanionOrder } from '../src/ai/dialogueOrders'
import * as harvestData from '../src/game/harvestData'
import {
    addInventoryItem,
    countInventoryItem,
    createItemInstance,
} from '../src/game/inventory'
import { distance } from '../src/game/math'
import { NavigationService } from '../src/game/navigation'
import { RewardReservations } from '../src/game/rewardReservations'
import type { GameRoom } from '../src/game/room'
import { advanceTravelFood } from '../src/game/travelFood'
import { appleInReach, travelAppleCount } from '../src/game/travelFoodTargets'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'
import { joinScenarioRoom, waitForScenario } from './scenarioRoomHelpers'

const field = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'east')).id
const start = { x: 216, y: 216 }
const hungry = (20 * SATIETY_DURATION_MS) / MAX_SATIETY
const rooms: GameRoom[] = []

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
})

afterEach(() => {
    rooms.splice(0).forEach((room) => room.stop())
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function tree(x: number): AdventureResourceNode {
    const bounds = { x, y: 208, width: 32, height: 16 }
    return {
        id: 'wayside-apple',
        kind: 'wood',
        source: 'tree',
        treeProfile: 'apple',
        phase: 'ready',
        remaining: 8,
        appleHarvest: { quantity: 1, readyAt: 0 },
        locationId: field,
        position: { x: x + 16, y: 216 },
        bounds,
        matureBounds: bounds,
        collisionBounds: bounds,
    }
}

function road(
    apples: number,
    treeX?: number,
    { actorId = 'npc_veteran_1', x = start.x } = {}
) {
    vi.spyOn(harvestData, 'loadHarvestSources').mockReturnValue(
        treeX === undefined ? [] : [tree(treeX)]
    )
    const room = createCityTestRoom(
        new NavigationService({
            id: 'companion-road',
            width: 40,
            height: 40,
            solid: Array<boolean>(1600).fill(false),
            solidLayerNames: [],
            tileWidth: 16,
            tileHeight: 16,
        })
    )
    rooms.push(room)
    const player = joinScenarioRoom(room, 'Путник')
    const npc = required(room.getCharacter(actorId))
    player.actor.locationId = field
    npc.locationId = field
    player.actor.position = { x: x - 24, y: start.y }
    npc.position = { x, y: start.y }
    npc.inventory.splice(0)
    if (apples > 0) {
        expect(
            addInventoryItem(npc.inventory, createItemInstance('food', apples))
        ).toBe(true)
    }
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Exercise ordinary model consent in the room without an inference provider.
    const { companions } = room['simulationFrame']()
    const order = (request: 'follow' | 'help' | 'wait' | 'guard') => {
        expect(
            applyNpcCompanionOrder(
                room,
                companions,
                npc,
                player.actor,
                request,
                room.gameplayNow()
            )
        ).toBe(true)
    }
    order('follow')
    const published = vi.spyOn(room, 'publishEvents')
    const actions = () =>
        published.mock.calls
            .flatMap(([events]) => events)
            .filter(
                (event) =>
                    event.actorId === npc.id &&
                    (event.kind === 'apple_shake' ||
                        event.kind === 'item_pickup' ||
                        event.kind === 'item_eat')
            )
    const fruit = () =>
        room
            .adventureForWorkers()
            .resourceSnapshot(field)
            .find(({ id }) => id === 'wayside-apple')?.appleHarvest?.quantity
    const stock = () => countInventoryItem(npc.inventory, 'food')
    const ground = () => room.snapshot(room.gameplayNow(), field).items
    room.start()
    return { room, npc, player, order, actions, fruit, stock, ground }
}

function dropApple(
    player: ReturnType<typeof joinScenarioRoom>,
    quantity = 1,
    expiresAt?: number
) {
    const apple = createItemInstance('food', quantity)
    if (expiresAt !== undefined) {
        apple.expiresAt = expiresAt
    }
    player.actor.inventory.push(apple)
    player.send({
        type: 'inventory_action',
        action: 'drop',
        itemInstanceId: apple.instanceId,
    })
    expect(player.actor.inventory).not.toContain(apple)
}

it.each(['npc_veteran_1', 'npc_princess_1'])(
    'lets %s eat the earliest expiring fresh portion while helping away from home',
    (id) => {
        const { player, npc, order, actions, stock } = road(2, undefined, {
            actorId: id,
        })
        order('help')
        const bread = createItemInstance('bread')
        npc.inventory.push(bread)
        npc.satietyReserveMs = hungry
        const possessions = structuredClone(player.actor.inventory)
        vi.advanceTimersByTime(500)
        expect(actions()).toMatchObject([{ kind: 'item_eat', itemId: 'bread' }])
        expect(npc.inventory).not.toContain(bread)
        expect(stock()).toBe(2)
        expect(npc.satietyReserveMs).toBeGreaterThan(hungry)
        expect(player.actor.inventory).toEqual(possessions)
        expect(npc.soul.companion).toMatchObject({
            order: 'help',
            leaderId: player.actor.id,
        })
    }
)

it('walks to a tree, shakes down a real apple, waits out the work lock, eats and catches up', () => {
    const { npc, player, actions, fruit, stock, ground } = road(0, 288)
    npc.satietyReserveMs = hungry
    expect(fruit()).toBe(1)
    waitForScenario(() => actions().length > 0, 2_000)
    const shake = required(actions()[0])
    expect(shake.kind).toBe('apple_shake')
    expect(npc.position.x).toBeGreaterThan(start.x)
    expect(fruit()).toBe(0)
    vi.advanceTimersByTime(APPLE_HARVEST.durationMs - 1)
    expect(ground()).toMatchObject([{ id: shake.worldItemId, itemId: 'food' }])
    expect(stock()).toBe(0)
    expect(npc.satietyReserveMs).toBeLessThan(hungry)
    player.send({ type: 'move_to', target: { x: 136, y: 216 } })
    waitForScenario(() => actions().length >= 3, 1_500)
    expect(actions().map(({ kind }) => kind)).toEqual([
        'apple_shake',
        'item_pickup',
        'item_eat',
    ])
    expect(npc.satietyReserveMs).toBeGreaterThan(hungry)
    expect(stock()).toBe(0)
    expect(ground()).toHaveLength(0)
    waitForScenario(
        () => distance(npc.position, player.actor.position) <= 28,
        3_000
    )
    expect(player.actor.position.x).toBeLessThan(150)
    expect(npc.soul.companion).toMatchObject({
        order: 'follow',
        leaderId: player.actor.id,
    })
})

it.each([0, 4, 5, 14, 15])(
    'limits a fed companion’s detour with %i apples across its stacks',
    (initial) => {
        const { npc, stock, actions, fruit } = road(initial, 288)
        vi.advanceTimersByTime(3_000)
        if (initial < 5) {
            expect(actions().map(({ kind }) => kind)).toEqual([
                'apple_shake',
                'item_pickup',
            ])
            expect(stock()).toBe(initial + 1)
            expect(fruit()).toBe(0)
        } else {
            expect(actions()).toHaveLength(0)
            expect(stock()).toBe(initial)
            expect(fruit()).toBe(1)
            expect(npc.position).toEqual(start)
        }
    }
)

it.each([5, 14, 15])(
    'collects without moving below the cap from a starting stock of %i',
    (initial) => {
        const { npc, stock, fruit } = road(initial, 256)
        vi.advanceTimersByTime(2_000)
        expect(stock()).toBe(Math.min(15, initial + 1))
        expect(fruit()).toBe(initial === 15 ? 1 : 0)
        expect(npc.position).toEqual(start)
    }
)

it('prefers a fresh player drop to an equally accessible tree and stops at 15', () => {
    const { player, ground, actions, stock, fruit } = road(14, 256)
    dropApple(player)
    expect(ground()).toMatchObject([{ itemId: 'food' }])
    vi.advanceTimersByTime(2_000)
    expect(actions()).toMatchObject([{ kind: 'item_pickup', itemId: 'food' }])
    expect(ground()).toHaveLength(0)
    expect(stock()).toBe(15)
    expect(fruit()).toBe(1)
})

it('leaves a whole stack on the ground if picking it up would exceed the cap', () => {
    const { player, ground, actions, stock } = road(14)
    dropApple(player, 2)
    vi.advanceTimersByTime(1_000)
    expect(ground()).toMatchObject([{ itemId: 'food', quantity: 2 }])
    expect(stock()).toBe(14)
    expect(actions()).toHaveLength(0)
})

it.each(['pickup', 'expiry'])(
    'abandons a distant apple lost to %s before the companion arrives',
    (loss) => {
        const { room, npc, ground, stock, actions, player } = road(0)
        const other = joinScenarioRoom(room, 'Садовник')
        other.actor.locationId = field
        other.actor.position = { x: 280, y: 208 }
        dropApple(other, 1, loss === 'expiry' ? Date.now() + 200 : undefined)
        const item = required(ground()[0])
        npc.satietyReserveMs = hungry
        waitForScenario(() => npc.position.x > start.x, 1_000)
        if (loss === 'pickup') {
            other.send({ type: 'pickup_item', worldItemId: item.id })
            expect(ground()).toHaveLength(0)
        }
        vi.advanceTimersByTime(1_500)
        if (loss === 'expiry') {
            expect(ground()).toMatchObject([{ itemId: 'spoiled_food' }])
        }
        expect(actions()).toHaveLength(0)
        expect(stock()).toBe(0)
        expect(npc.satietyReserveMs).toBeLessThan(hungry)
        expect(
            distance(npc.position, player.actor.position)
        ).toBeLessThanOrEqual(28)
    }
)

it('does not feed the companion when another player takes the last shaken apple', () => {
    const { room, npc, ground, stock, actions, fruit } = road(0, 256)
    const other = joinScenarioRoom(room, 'Садовник')
    other.actor.locationId = field
    other.actor.position = { x: 240, y: 240 }
    npc.satietyReserveMs = hungry
    waitForScenario(() => fruit() === 0, 1_000)
    expect(npc.isActionLocked(room.gameplayNow())).toBe(true)
    const before = countInventoryItem(other.actor.inventory, 'food')
    other.send({ type: 'pickup_item', worldItemId: required(ground()[0]).id })
    expect(ground()).toHaveLength(0)
    expect(countInventoryItem(other.actor.inventory, 'food')).toBe(before + 1)
    vi.advanceTimersByTime(1_500)
    expect(actions()).toMatchObject([{ kind: 'apple_shake' }])
    expect(stock()).toBe(0)
    expect(npc.satietyReserveMs).toBeLessThan(hungry)
    expect(fruit()).toBe(0)
})

it('leaves the fallen apple behind and follows the leader through the border', () => {
    const { npc, player, ground, actions, stock, fruit } = road(0, 96, {
        x: 56,
    })
    waitForScenario(() => fruit() === 0, 1_000)
    const fallen = required(ground()[0])
    player.send({ type: 'move_input', axis: { x: -1, y: 0 } })
    waitForScenario(() => player.actor.locationId === CENTER_LOCATION_ID, 750)
    player.send({ type: 'move_input', axis: { x: 0, y: 0 } })
    expect(npc.locationId).toBe(field)
    waitForScenario(() => npc.locationId === CENTER_LOCATION_ID, 3_000)
    expect(ground()).toEqual([fallen])
    expect(actions()).toMatchObject([{ kind: 'apple_shake' }])
    expect(stock()).toBe(0)
    expect(npc.soul.companion?.order).toBe('follow')
})

it.each(['wait', 'guard'] as const)(
    'abandons the tree after a new %s order',
    (request) => {
        const { npc, order, actions, fruit } = road(0, 288)
        waitForScenario(() => npc.position.x > start.x, 1_000)
        order(request)
        const stopped = { ...npc.position }
        vi.advanceTimersByTime(2_000)
        expect(npc.position).toEqual(stopped)
        expect(npc.soul.companion?.order).toBe(request)
        expect(actions()).toHaveLength(0)
        expect(fruit()).toBe(1)
    }
)

it('preserves a new controller’s movement instead of following the old apple path', () => {
    const { npc, room, actions, fruit } = road(0, 288)
    waitForScenario(() => npc.position.x > start.x, 1_000)
    const target = { x: 216, y: 296 }
    expect(
        room.decideForAgent(npc.id, { type: 'move_to', target }).accepted
    ).toBe(true)
    vi.advanceTimersByTime(2_000)
    expect(distance(npc.position, target)).toBeLessThan(4)
    expect(npc.soul.controlSource).toBe('model')
    expect(actions()).toHaveLength(0)
    expect(fruit()).toBe(1)
})

it('counts fresh free portions across stacks and keeps a promised portion after a pickup', () => {
    const { npc, player, stock, actions, room } = road(15)
    const reserved = required(npc.inventory[0])
    const promises = new RewardReservations()
    expect(
        promises.reserve(
            'delivery',
            { inventory: npc.inventory, wallet: { gold: 0 } },
            0,
            [{ instanceId: reserved.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    expect(travelAppleCount(npc, room.realNow())).toBe(14)
    // Both drops must land within pickup reach. The nearer stack is too large.
    player.actor.position = { x: start.x - 14, y: start.y - 6 }
    dropApple(player, 2)
    dropApple(player)
    vi.advanceTimersByTime(1_500)
    expect(actions()).toMatchObject([{ kind: 'item_pickup' }])
    expect(stock()).toBe(16)
    expect(promises.valid('delivery')).toBe(true)
    expect(travelAppleCount(npc, room.realNow())).toBe(15)
})

it('does not shake a tree with no available bag space', () => {
    const { npc, fruit, actions } = road(0, 256)
    while (npc.inventory.length < INVENTORY_CAPACITY) {
        npc.inventory.push(createItemInstance('old_sword'))
    }
    vi.advanceTimersByTime(1_500)
    expect(fruit()).toBe(1)
    expect(actions()).toHaveLength(0)
})

it('checks total travel distance, not just the gap to a visible tree', () => {
    const { room, npc, player, actions } = road(0, 288)
    const nav = room.navigationFor(npc)
    vi.spyOn(nav, 'findPathWorld').mockImplementation((_from, to) => [
        { x: 216, y: 312 },
        to,
    ])
    expect(advanceTravelFood(npc, room, room.gameplayNow(), player.actor)).toBe(
        false
    )
    expect(npc.hasPath()).toBe(false)
    expect(actions()).toHaveLength(0)
})

it('skips the shake if the last step used up the time needed to finish it', () => {
    const { npc, room, player, fruit, actions } = road(0, 288)
    const now = room.gameplayNow()
    expect(advanceTravelFood(npc, room, now, player.actor)).toBe(true)
    const tree = { kind: 'tree', id: 'wayside-apple' } as const
    waitForScenario(() => appleInReach(npc, room, tree, 0) === true, 1_000)
    const late = now + 4_000 - APPLE_HARVEST.durationMs
    expect(advanceTravelFood(npc, room, late, player.actor)).toBe(false)
    expect(npc.hasPath()).toBe(false)
    expect(fruit()).toBe(1)
    expect(actions()).toHaveLength(0)
})

it.each(['timeout', 'danger', 'distance', 'damage'] as const)(
    'abandons the same unfinished detour on %s and leaves the crop untouched',
    (reason) => {
        const { room, npc, player, fruit } = road(0, 288)
        const leader = player.actor
        const tick = (elapsed: number) =>
            advanceTravelFood(npc, room, room.gameplayNow() + elapsed, leader)
        const tile = room.navigationFor(npc).grid.tileWidth
        leader.position.x = npc.position.x - 3 * tile - 1
        expect(tick(0)).toBe(false)
        leader.position.x += 1
        expect(tick(0)).toBe(true)
        expect(npc.hasPath()).toBe(true)
        leader.position.x = npc.position.x - 10 * tile
        expect(tick(1)).toBe(true)
        if (reason === 'distance') {
            leader.position.x -= 1
        } else if (reason === 'danger') {
            vi.spyOn(room, 'findVisibleTarget').mockReturnValue(leader)
        } else if (reason === 'damage') {
            npc.applyDamage(1, room.gameplayNow() + 1)
        }
        expect(tick(reason === 'timeout' ? 4_000 : 2)).toBe(false)
        expect(npc.hasPath()).toBe(false)
        expect(fruit()).toBe(1)
        if (reason === 'damage') {
            leader.position.x = npc.position.x - 24
            expect(tick(502)).toBe(false)
            expect(tick(5_002)).toBe(true)
        }
    }
)
