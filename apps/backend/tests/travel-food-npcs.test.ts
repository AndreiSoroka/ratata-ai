import {
    CENTER_LOCATION_ID,
    HUNGRY_SATIETY,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ashBoundSkeletons } from '../src/game/ashSkeletonState'
import { satietyPoints } from '../src/game/characterHunger'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { necromancerController } from '../src/game/necromancerController'
import * as tactics from '../src/game/necromancerTactics'
import type { GameRoom } from '../src/game/room'
import { SAVVA_ID } from '../src/game/savvaTerritory'
import { snapshotSlimeFeeding } from '../src/game/slimeFeeding'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'
import { existingNpc } from './npcAiRoomHelpers'
import { joinScenarioRoom, waitForScenario } from './scenarioRoomHelpers'

const hunger = HUNGRY_SATIETY * (SATIETY_DURATION_MS / MAX_SATIETY)
let room: GameRoom

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(120_000)
    room = createCityTestRoom(undefined, { emptyWorldMode: 'always' })
})

afterEach(() => {
    room.stop()
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('keeps Savva’s own apple while protected by skeletons and eats it after losing their protection', () => {
    const savva = existingNpc(room, SAVVA_ID)
    const escort = ashBoundSkeletons(savva)
    expect(escort.length).toBeGreaterThan(0)
    savva.inventory.push(createItemInstance('food', 1, room.realNow()))
    // The idle loot policy must not spend the ration for incidental healing.
    savva.hp -= 1
    savva.satietyReserveMs = hunger
    room.start()
    vi.advanceTimersByTime(350)
    expect(savva.satietyReserveMs).toBe(hunger)
    expect(countInventoryItem(savva.inventory, 'food')).toBe(1)

    for (const skeleton of escort) {
        skeleton.tags.add('offline')
    }
    waitForScenario(() => satietyPoints(savva) > HUNGRY_SATIETY, 1_000)
    expect(countInventoryItem(savva.inventory, 'food')).toBe(0)
})

it('lets wounded Savva eat from his bag during recovery once the threat has gone', () => {
    const savva = existingNpc(room, SAVVA_ID)
    for (const skeleton of ashBoundSkeletons(savva)) {
        skeleton.tags.add('offline')
    }
    const threat = joinScenarioRoom(room, 'Враг').actor
    threat.locationId = savva.locationId
    threat.position = { ...savva.position, x: savva.position.x + 32 }
    savva.hp = Math.floor(savva.maxHp / 3)
    savva.inventory.push(createItemInstance('food', 1, room.realNow()))
    savva.satietyReserveMs = hunger
    const scene = tactics.observeNecromancerScene(
        savva,
        room,
        room.gameplayNow()
    )
    vi.spyOn(tactics, 'observeNecromancerScene').mockReturnValueOnce({
        ...scene,
        threat,
    })
    room.start()
    vi.advanceTimersByTime(50)
    expect(countInventoryItem(savva.inventory, 'food')).toBe(1)
    waitForScenario(() => satietyPoints(savva) > HUNGRY_SATIETY, 1_000)
    expect(savva.hp).toBeLessThan(savva.maxHp * 0.8)
    expect(countInventoryItem(savva.inventory, 'food')).toBe(0)
})

it('lets unprotected Savva take a loose apple only when hungry, without a leader', () => {
    const savva = existingNpc(room, SAVVA_ID)
    for (const skeleton of ashBoundSkeletons(savva)) {
        skeleton.tags.add('offline')
    }
    const apple = createItemInstance('food', 1, room.realNow())
    savva.inventory.push(apple)
    const drop = room.requestInventoryAction(
        savva,
        {
            type: 'inventory_action',
            action: 'drop',
            itemInstanceId: apple.instanceId,
        },
        room.gameplayNow()
    )
    expect(drop.accepted).toBe(true)
    const receipts = vi.spyOn(room, 'publishEvents')
    const meals = () =>
        receipts.mock.calls
            .flatMap(([events]) => events)
            .filter(
                (event) => event.actorId === savva.id && event.itemId === 'food'
            )
            .map((event) => event.kind)
    room.start()
    vi.advanceTimersByTime(50)
    expect(meals()).toEqual([])

    savva.satietyReserveMs = hunger
    waitForScenario(() => satietyPoints(savva) > HUNGRY_SATIETY, 2_000)
    expect(meals()).toEqual(['item_pickup', 'item_eat'])
    expect(countInventoryItem(savva.inventory, 'food')).toBe(0)
})

it('clears Savva’s apple route when he switches to a dash', () => {
    const savva = existingNpc(room, SAVVA_ID)
    for (const skeleton of ashBoundSkeletons(savva)) {
        skeleton.tags.add('offline')
    }
    const visitor = joinScenarioRoom(room, 'Путник')
    visitor.actor.locationId = savva.locationId
    visitor.actor.position = { ...savva.position, x: savva.position.x + 40 }
    const apple = createItemInstance('food', 1, room.realNow())
    visitor.actor.inventory.push(apple)
    visitor.send({
        type: 'inventory_action',
        action: 'drop',
        itemInstanceId: apple.instanceId,
    })
    savva.satietyReserveMs = hunger
    room.start()
    vi.advanceTimersByTime(50)
    expect(savva.hasPath()).toBe(true)
    const now = room.gameplayNow() + 300
    savva.movement.dashUntil = now + 100
    required(necromancerController(savva)).update(savva, room, now)
    expect(savva.hasPath()).toBe(false)
    expect(countInventoryItem(savva.inventory, 'food')).toBe(0)
})

function followAtHerb() {
    const kaplya = existingNpc(room, 'npc_magic_slime_1')
    const leader = joinScenarioRoom(room, 'Путник').actor
    const east = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'east'))
    const herb = required(
        room
            .adventureForWorkers()
            .slimeForage.herbs.list(east.id, room.gameplayNow())[0]
    )
    for (const actor of [leader, kaplya]) {
        actor.locationId = herb.locationId
        actor.position = { ...herb.position }
    }
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Give the room controller an ordinary, consented follow order before its first tick.
    const { companions, characters } = room['simulationFrame']()
    companions.handle(
        leader,
        { type: 'companion_request', request: 'follow', targetId: kaplya.id },
        characters.values(),
        room.gameplayNow()
    )
    expect(kaplya.soul.companion?.leaderId).toBe(leader.id)
    expect(countInventoryItem(kaplya.inventory, 'food')).toBe(1)
    return { kaplya, leader }
}

it('lets hungry Kaplya eat the carried apple before starting the usual herb meal on the road', () => {
    const { kaplya, leader } = followAtHerb()
    kaplya.satietyReserveMs = hunger
    room.start()
    vi.advanceTimersByTime(50)
    expect(countInventoryItem(kaplya.inventory, 'food')).toBe(0)
    expect(satietyPoints(kaplya)).toBeGreaterThan(HUNGRY_SATIETY)
    waitForScenario(
        () => snapshotSlimeFeeding(kaplya, room.gameplayNow())?.kind === 'herb',
        1_000
    )
    expect(kaplya.soul.companion?.leaderId).toBe(leader.id)
})

it('keeps an existing herb meal when Kaplya gets hungry during it', () => {
    const { kaplya } = followAtHerb()
    kaplya.satietyReserveMs = hunger + 100
    room.start()
    vi.advanceTimersByTime(50)
    const meal = required(snapshotSlimeFeeding(kaplya, room.gameplayNow()))
    expect(meal.kind).toBe('herb')
    vi.advanceTimersByTime(500)
    expect(satietyPoints(kaplya)).toBeLessThanOrEqual(HUNGRY_SATIETY)
    expect(snapshotSlimeFeeding(kaplya, room.gameplayNow())).toEqual({
        kind: 'herb',
        msLeft: meal.msLeft - 500,
    })
    expect(countInventoryItem(kaplya.inventory, 'food')).toBe(1)
})
