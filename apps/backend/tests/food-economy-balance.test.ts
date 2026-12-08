import {
    CENTER_LOCATION_ID,
    HERBALIST_MERCHANT_ID,
    type MarketItemId,
    type MarketSnapshot,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { seededRoll } from '../../../scripts/generate-dungeons.mjs'
import {
    advanceCharacterSatiety,
    satietyPoints,
    usesSatiety,
} from '../src/game/characterHunger'
import { periodMs } from '../src/game/cityEconomyStock'
import { advanceWorldCharacter } from '../src/game/roomCharacterMovement'
import { resourceOccupants } from '../src/game/roomEconomy'
import { WorldMaps } from '../src/game/worldMaps'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'

const extendedRun = process.env['RATATA_FULL_CITY_BALANCE'] === '1'
const periods = extendedRun ? 36 : 6
const simulatedDuration = extendedRun ? 'six hours' : 'an hour'
const stepMs = 250
const workStepMs = 500
const workerIds = [
    'npc_lumberjack_1',
    'npc_miner_1',
    'npc_farmer_1',
    'npc_smith_1',
    'npc_baker_1',
    'npc_merchant_1',
    HERBALIST_MERCHANT_ID,
] as const

it.each([
    ['active', 'novogorod-warehouse'],
    ['silent', 'novogorod-warehouse-3'],
] as const)(
    `feeds Novogorod through ${simulatedDuration} of ordinary work with the Bell %s`,
    (bell, seed) => {
        let now = 0
        const roll = seededRoll(seed)
        vi.spyOn(Math, 'random').mockImplementation(
            () => roll(2 ** 32) / 2 ** 32
        )
        const maps = new WorldMaps({ seed: 'fortifications-browser-2026' })
        const room = createCityTestRoom(maps.navigation(CENTER_LOCATION_ID), {
            worldMaps: maps,
            initialBellState: bell,
            emptyWorldMode: 'online_ai',
            npcIdentitySeed: seed,
            npcSpeechSeed: seed,
            worldClock: () => now,
        })
        // Ordinary shifts exercise the actual worker commands, routes, recipes
        // and food decay. Worker-request tests exercise hostile disruptions.
        vi.spyOn(room, 'findVisibleTarget').mockReturnValue(undefined)
        const adventure = room.adventureForWorkers()
        // eslint-disable-next-line @typescript-eslint/dot-notation -- Drive the actual worker controllers and map.
        const frame = room['simulationFrame']()
        const workers = workerIds.map((id) => required(room.getCharacter(id)))
        const residents = [...frame.characters.values()].filter(
            (actor) =>
                actor.spawnLocationId === CENTER_LOCATION_ID &&
                actor.faction === 'peaceful' &&
                usesSatiety(actor)
        )
        expect(residents).toHaveLength(bell === 'active' ? 19 : 18)
        const navigationFor = (id: string) => frame.world.get(id).navigation
        const occupants = (id: string) => resourceOccupants(frame.world, id)
        const yielding = new Set<string>()
        const market = () =>
            required(adventure.economy.snapshot(CENTER_LOCATION_ID, now))
        const initial = market()
        const windows: MarketSnapshot[] = []
        let minimum = 100
        try {
            for (let interval = 0; interval < periods; interval += 1) {
                const end = now + periodMs
                while (now < end) {
                    now += stepMs
                    for (const actor of residents) {
                        const events = advanceCharacterSatiety(actor, now, room)
                        if (events.length > 0) {
                            frame.onEvents(events)
                        }
                    }
                    minimum = Math.min(minimum, ...residents.map(satietyPoints))
                    const workTick = now % workStepMs === 0
                    if (workTick) {
                        room.social.update(now, workers)
                        adventure.update(now, navigationFor, workers, occupants)
                    }
                    const meals = adventure.economy.feedResidents(
                        residents,
                        now
                    )
                    if (meals.length > 0) {
                        frame.onEvents(meals)
                    }
                    for (const worker of workers) {
                        if (workTick) {
                            frame.controllers
                                .get(worker.id)
                                ?.update(worker, room, now)
                        }
                        advanceWorldCharacter(
                            worker,
                            { ...frame, now, deltaMs: stepMs },
                            yielding
                        )
                    }
                    adventure.advanceFarmSowing(now, navigationFor)
                }
                windows.push(market())
            }
        } finally {
            room.stop()
        }

        expect(minimum).toBeGreaterThan(0)
        expect(residents.every((resident) => resident.alive)).toBe(true)
        const last = required(windows.at(-1))
        for (const item of ['grain', 'wood', 'bread', 'food'] as const) {
            const rows = windows.map((snapshot) => row(snapshot, item))
            const received = rows.reduce(
                (sum, entry) => sum + entry.deliveredLast10Minutes,
                0
            )
            const spent = rows.reduce(
                (sum, entry) => sum + entry.consumedLast10Minutes,
                0
            )
            const spoiled = rows.reduce(
                (sum, entry) => sum + entry.spoiledLast10Minutes,
                0
            )
            if (item !== 'food') {
                expect(received, item).toBeGreaterThan(0)
                expect(spent, item).toBeGreaterThan(0)
            }
            expect(row(last, item).stock, item).toBe(
                row(initial, item).stock + received - spent - spoiled
            )
        }
    },
    extendedRun ? 600_000 : 180_000
)

function row(market: MarketSnapshot, itemId: MarketItemId) {
    return required(market.rows.find((entry) => entry.itemId === itemId))
}
