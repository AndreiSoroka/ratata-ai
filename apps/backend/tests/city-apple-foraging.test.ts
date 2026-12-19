import {
    BAKER_NPC_ID,
    CENTER_LOCATION_ID,
    INVENTORY_CAPACITY,
    isEdibleItem,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { isForagingForCity } from '../src/game/cityAppleForaging'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { advanceRoomSimulation } from '../src/game/roomSimulation'
import { WorldMaps } from '../src/game/worldMaps'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

function hungryCity(satiety: number) {
    vi.stubGlobal('Bun', { env: {} })
    let now = 0
    const worldMaps = new WorldMaps({ seed: 'city-apple-foraging' })
    const room = createCityTestRoom(worldMaps.navigation(CENTER_LOCATION_ID), {
        worldMaps,
        worldClock: () => now,
        emptyWorldMode: 'always',
        initialBellState: 'silent',
    })
    const economy = room.adventureForWorkers().economy
    const stock = required(economy.questInventory(CENTER_LOCATION_ID))
    // Test a real supply interruption with no ingredients available to the bakery.
    stock.splice(
        0,
        stock.length,
        ...stock.filter(
            ({ itemId }) =>
                !isEdibleItem(itemId) && itemId !== 'grain' && itemId !== 'wood'
        )
    )
    const mira = required(room.getCharacter('npc_friendly_girl_1'))
    const hungry = [
        required(room.getCharacter(BAKER_NPC_ID)),
        required(room.getCharacter('npc_weaver_1')),
    ]
    for (const actor of hungry) {
        actor.satietyReserveMs = satiety * (SATIETY_DURATION_MS / MAX_SATIETY)
        actor.inventory.splice(0)
    }
    const merchant = required(room.getCharacter('npc_merchant_1'))
    merchant.alive = false
    merchant.tags.add('state.retired')
    const events = vi.spyOn(room, 'publishEvents')
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Drive the ordinary simulation on a deterministic clock.
    const frame = room['simulationFrame']()
    const advance = (ms: number) => {
        for (let elapsed = 0; elapsed < ms; elapsed += 250) {
            now += 250
            advanceRoomSimulation({ ...frame, now, deltaMs: 250 })
        }
    }
    return { room, economy, stock, mira, hungry, events, advance }
}

it(
    'waits for a sustained shortage, then walks to apple trees and delivers without a merchant or a player',
    { timeout: 60_000 },
    () => {
        const { room, economy, stock, mira, hungry, events, advance } =
            hungryCity(35)
        try {
            const busy = vi
                .spyOn(room.social.npcSpeech, 'hasRequest')
                .mockImplementation((id) => id === 'npc_princess_1')
            advance(30_000)
            expect(isForagingForCity(mira)).toBe(false)
            advance(250)
            expect(isForagingForCity(mira)).toBe(true)
            for (const id of [
                'npc_princess_1',
                'npc_wanderer_1',
                'npc_wanderer_2',
                'npc_guard_1',
                'npc_farmer_1',
            ]) {
                expect(isForagingForCity(required(room.getCharacter(id)))).toBe(
                    false
                )
            }
            advance(45_000)
            const shakes = events.mock.calls
                .flatMap(([value]) => value)
                .filter(({ kind }) => kind === 'apple_shake')
            expect(shakes.length).toBeGreaterThan(1)
            expect(
                new Set(shakes.map(({ nodeId }) => nodeId)).size
            ).toBeGreaterThan(1)
            const apples = required(
                economy
                    .snapshot(CENTER_LOCATION_ID, room.gameplayNow())
                    ?.rows.find(({ itemId }) => itemId === 'food')
            )
            expect(apples.deliveredLast10Minutes).toBeGreaterThan(0)
            expect(apples.deliveredLast10Minutes).toBeLessThanOrEqual(
                shakes.length
            )
            expect(countInventoryItem(stock, 'food')).toBe(
                apples.deliveredLast10Minutes - apples.consumedLast10Minutes
            )
            expect(hungry.every(({ alive }) => alive)).toBe(true)

            // A recovered food supply lets anyone already on a delivery finish, then leave the orchards.
            stock.push(
                ...Array.from({ length: 10 }, () =>
                    createItemInstance('bread', 1, room.realNow())
                )
            )
            advance(20_000)
            expect(isForagingForCity(mira)).toBe(false)
            busy.mockRestore()
        } finally {
            room.stop()
        }
    }
)

it('delivers both picked apples from a full bag and leaves the resident’s own apple in its slot', () => {
    const { room, economy, mira, advance } = hungryCity(15)
    try {
        vi.spyOn(room.social.npcSpeech, 'hasRequest').mockImplementation(
            (id) => id !== mira.id
        )
        const apple = required(
            mira.inventory.find((item) => item.itemId === 'food')
        )
        while (mira.inventory.length < INVENTORY_CAPACITY) {
            mira.inventory.push(createItemInstance('wood'))
        }
        const delivery = vi.spyOn(economy, 'recordQuestDelivery')
        for (
            let ms = 0;
            ms < 60_000 && delivery.mock.calls.length === 0;
            ms += 250
        ) {
            advance(250)
        }
        expect(delivery).toHaveBeenCalledWith(
            CENTER_LOCATION_ID,
            'food',
            2,
            expect.any(Number)
        )
        expect(mira.inventory).toContainEqual(apple)
        expect(countInventoryItem(mira.inventory, 'food')).toBe(1)
    } finally {
        room.stop()
    }
})

it('responds immediately to critical hunger and abandons its own walk when danger appears', () => {
    const { room, mira, hungry, advance } = hungryCity(15)
    try {
        const target = vi.spyOn(room, 'findVisibleTarget')
        advance(250)
        expect(isForagingForCity(mira)).toBe(true)
        const previousPath = mira.path
        target.mockImplementation((actor) =>
            actor === mira ? hungry[0] : undefined
        )
        advance(250)
        expect(isForagingForCity(mira)).toBe(false)
        expect(mira.path).not.toBe(previousPath)
        expect(hungry.every(({ alive }) => alive)).toBe(true)
    } finally {
        room.stop()
    }
})
