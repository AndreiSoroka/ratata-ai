import {
    type GameEventPayload,
    ITEM_DEFINITIONS,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
    WESTERN_RUINS_LOCATION_ID,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { ashBoundSkeletons } from '../src/game/ashSkeletonState'
import { restoreCharacter } from '../src/game/characterRecovery'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { RewardReservations } from '../src/game/rewardReservations'
import type { GameRoom } from '../src/game/room'
import { advanceRoomHunger } from '../src/game/roomHunger'
import { SAVVA_ID } from '../src/game/savvaTerritory'
import { eatTravelMeal } from '../src/game/travelMeals'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const pointMs = SATIETY_DURATION_MS / MAX_SATIETY
const appleMs = required(ITEM_DEFINITIONS.food.restoreSatiety) * pointMs
const rooms: GameRoom[] = []

afterEach(() => {
    rooms.splice(0).forEach((room) => room.stop())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

function travelers(role: 'follow' | 'help' | 'savva' = 'follow') {
    vi.stubGlobal('Bun', { env: {} })
    let now = 0
    const room = createCityTestRoom(undefined, {
        worldClock: () => now,
        emptyWorldMode: 'always',
    })
    rooms.push(room)
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Drive the hunger phase independently of the next controller turn.
    const frame = room['simulationFrame']()
    const leader = joinScenarioRoom(room, 'Путник').actor
    const actor = required(
        room.getCharacter(role === 'savva' ? SAVVA_ID : 'npc_veteran_1')
    )
    actor.locationId = leader.locationId = WESTERN_RUINS_LOCATION_ID
    leader.position = { ...actor.position }
    if (role === 'savva') {
        for (const skeleton of ashBoundSkeletons(actor)) {
            skeleton.tags.add('offline')
        }
    } else {
        frame.companions.handle(
            leader,
            {
                type: 'companion_request',
                request: role,
                targetId: actor.id,
            },
            frame.characters.values(),
            now
        )
        expect(actor.soul.companion?.order).toBe(role)
    }
    actor.inventory.splice(0)
    actor.satietyReserveMs = 1000
    const advance = (deltaMs: number) => {
        now += deltaMs
        const events: GameEventPayload[] = []
        advanceRoomHunger({
            ...frame,
            now,
            deltaMs,
            onEvents: (batch) => events.push(...batch),
        })
        return events.filter(
            (event) => event.actorId === actor.id || event.targetId === actor.id
        )
    }
    return { actor, leader, room, companions: frame.companions, advance }
}

it.each(['follow', 'help', 'savva'] as const)(
    'settles only missed hunger boundaries for %s and charges the remaining elapsed time',
    (role) => {
        const { actor, advance } = travelers(role)
        actor.inventory.push(createItemInstance('food', 2, 0))
        expect(advance(999)).toEqual([])
        expect(advance(appleMs + 2).map(({ kind }) => kind)).toEqual([
            'item_eat',
            'item_eat',
        ])
        expect(actor.alive).toBe(true)
        expect(actor.satietyReserveMs).toBe(appleMs - 1)
        expect(actor.inventory).toHaveLength(0)
        expect(advance(appleMs - 1)).toContainEqual(
            expect.objectContaining({ kind: 'death' })
        )
        expect(actor.alive).toBe(false)
    }
)

it('does not spend a second portion when the home city already settled the meal', () => {
    const { actor, leader, advance } = travelers()
    actor.locationId = leader.locationId = actor.spawnLocationId
    actor.inventory.push(createItemInstance('food', 2, 0))
    expect(advance(1000).map(({ kind }) => kind)).toEqual(['item_eat'])
    expect(countInventoryItem(actor.inventory, 'food')).toBe(1)
    expect(actor.satietyReserveMs).toBe(appleMs)
})

it('uses only fresh unreserved portions on a nonexclusive lease and leaves the leader’s bag intact', () => {
    const { actor, leader, companions, advance } = travelers()
    const fruit = createItemInstance('food', 2, 0)
    const bread = { ...createItemInstance('bread', 1, 0), expiresAt: 1000 }
    actor.inventory.push(bread, fruit)
    const leadersApple = createItemInstance('food', 1, 0)
    leader.inventory.push(leadersApple)
    const reservations = new RewardReservations()
    expect(
        reservations.reserve(
            'reward',
            { inventory: actor.inventory, wallet: { gold: 0 } },
            0,
            [{ instanceId: fruit.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    expect(companions.claimModelControl(actor, 'conversation', 0, false)).toBe(
        true
    )
    expect(advance(1000)).toContainEqual(
        expect.objectContaining({ kind: 'item_eat', itemId: 'food' })
    )
    expect(countInventoryItem(actor.inventory, 'spoiled_food')).toBe(1)
    expect(advance(appleMs)).toContainEqual(
        expect.objectContaining({ kind: 'death' })
    )
    expect(reservations.valid('reward')).toBe(true)
    expect(leader.inventory).toContainEqual(leadersApple)
})

it.each(['exclusive', 'revived leader', 'wait', 'cart'])(
    'does not claim a missed meal under conflicting control: %s',
    (reason) => {
        const { actor, leader, companions, advance } = travelers()
        actor.inventory.push(createItemInstance('food', 1, 0))
        if (reason === 'exclusive') {
            expect(companions.claimModelControl(actor, 'movement', 0)).toBe(
                true
            )
        } else if (reason === 'revived leader') {
            leader.applyDamage(leader.hp, 10)
            restoreCharacter(leader, 20, false)
        } else if (reason === 'wait') {
            companions.handle(
                leader,
                {
                    type: 'companion_request',
                    targetId: actor.id,
                    request: 'wait',
                },
                [actor, leader],
                0
            )
        } else {
            actor.cart = {
                kind: 'cart',
                id: 'cart',
                locationId: actor.locationId,
                position: { ...actor.position },
                facing: 'down',
                carrierId: actor.id,
                attachmentRevision: 1,
                contents: [],
                opened: false,
            }
        }
        expect(advance(1000)).toContainEqual(
            expect.objectContaining({ kind: 'death' })
        )
        expect(countInventoryItem(actor.inventory, 'food')).toBe(1)
    }
)

it('requires a completed inventory action for an ordinary snack', () => {
    const { room, actor } = travelers()
    actor.inventory.push(createItemInstance('food', 1, 0))
    actor.lockAction(0, 100)
    expect(eatTravelMeal(actor, room, 99)).toBe(false)
    expect(countInventoryItem(actor.inventory, 'food')).toBe(1)
    expect(eatTravelMeal(actor, room, 100)).toBe(true)
    expect(actor.inventory).toHaveLength(0)
})
