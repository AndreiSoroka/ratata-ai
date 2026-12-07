import {
    CENTER_LOCATION_ID,
    FURNACE_FUEL_OPTIONS,
    HERBALIST_MERCHANT_ID,
    isEdibleItem,
    type MarketItemId,
    type MarketRow,
    ovenBatchCosts,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { seededRoll } from '../../../scripts/generate-dungeons.mjs'
import { CITY_BREAD_PORTIONS_PER_BAKE } from '../src/game/bakeryProduction'
import { periodMs } from '../src/game/cityEconomyStock'
import { advanceWorldCharacter } from '../src/game/roomCharacterMovement'
import { resourceOccupants } from '../src/game/roomEconomy'
import { WorldMaps } from '../src/game/worldMaps'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'

const periods = 6
const stepMs = 250
const simulationSeed = 'novogorod-warehouse'
const workerIds = [
    'npc_lumberjack_1',
    'npc_miner_1',
    'npc_farmer_1',
    'npc_smith_1',
    'npc_baker_1',
    'npc_merchant_1',
    HERBALIST_MERCHANT_ID,
] as const

it('supplies 80–90% of the planned city demand from normal NPC work alone', () => {
    let now = 0
    const roll = seededRoll(simulationSeed)
    vi.spyOn(Math, 'random').mockImplementation(() => roll(2 ** 32) / 2 ** 32)
    const maps = new WorldMaps({ seed: 'fortifications-browser-2026' })
    const room = createCityTestRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
        initialBellState: 'active',
        emptyWorldMode: 'online_ai',
        npcIdentitySeed: simulationSeed,
        npcSpeechSeed: simulationSeed,
        worldClock: () => now,
    })
    // Balance ordinary shifts. The worker request tests exercise interruptions separately.
    vi.spyOn(room, 'findVisibleTarget').mockReturnValue(undefined)
    const adventure = room.adventureForWorkers()
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Use the room's actual controllers and map in the simulation.
    const frame = room['simulationFrame']()
    const workers = workerIds.map((id) => required(room.getCharacter(id)))
    const navigationFor = (id: string) => frame.world.get(id).navigation
    const occupants = (id: string) => resourceOccupants(frame.world, id)
    const yielding = new Set<string>()
    const windows = []
    try {
        for (let interval = 0; interval < periods; interval += 1) {
            const end = now + periodMs
            while (now < end) {
                now += stepMs
                room.social.update(now, workers)
                adventure.update(now, navigationFor, workers, occupants)
                for (const worker of workers) {
                    frame.controllers.get(worker.id)?.update(worker, room, now)
                    advanceWorldCharacter(
                        worker,
                        { ...frame, now, deltaMs: stepMs },
                        yielding
                    )
                }
                adventure.advanceFarmSowing(now, navigationFor)
            }
            windows.push(
                required(adventure.economy.snapshot(CENTER_LOCATION_ID, now))
            )
        }
    } finally {
        room.stop()
    }

    const market = required(windows.at(-1))
    const rows = windows.flatMap((window) => window.rows)
    const rate = (
        matches: (row: MarketRow) => boolean,
        field: 'deliveredLast10Minutes' | 'consumedLast10Minutes'
    ) =>
        rows.filter(matches).reduce((sum, row) => sum + row[field], 0) / periods
    const materialRate = (itemId: MarketItemId) =>
        rate((row) => row.itemId === itemId, 'deliveredLast10Minutes')
    const residentRate = (itemId: MarketItemId) =>
        required(market.rows.find((row) => row.itemId === itemId))
            .consumptionPer10Minutes
    const bakery = ovenBatchCosts('bread', CITY_BREAD_PORTIONS_PER_BAKE)
    const furnace = FURNACE_FUEL_OPTIONS.wood
    const foods = (row: MarketRow) => isEdibleItem(row.itemId)
    const supply = {
        food: rate(foods, 'deliveredLast10Minutes'),
        grain: materialRate('grain'),
        wood: materialRate('wood'),
    }
    // Scheduled demand includes the resident meals and workshop inputs even when
    // finite stocks prevent a resident meal or a production batch from happening.
    const demand = {
        food: required(market.foodDemandPer10Minutes),
        grain: residentRate('grain') + (bakery.grain ?? 0),
        wood:
            residentRate('wood') +
            bakery.wood +
            residentRate('scrap') * furnace.wood,
    }
    for (const itemId of ['food', 'grain', 'wood'] as const) {
        const coverage = supply[itemId] / demand[itemId]
        const context = `${itemId}: ${String(supply[itemId])} supplied / ${String(demand[itemId])} demanded per 10 min`
        expect(coverage, context).toBeGreaterThanOrEqual(0.8)
        expect(coverage, context).toBeLessThanOrEqual(0.9)
    }
    for (const itemId of [
        'food',
        'bread',
        'brushwood',
        'herbs',
        'iron_ore',
        'scrap',
    ] as const) {
        expect(materialRate(itemId), itemId).toBeGreaterThan(0)
    }
    expect(rate(foods, 'consumedLast10Minutes')).toBeGreaterThan(0)
    expect(
        rate((row) => row.itemId === 'wood', 'consumedLast10Minutes')
    ).toBeGreaterThan(residentRate('wood'))
    expect(
        rate((row) => row.itemId === 'grain', 'consumedLast10Minutes')
    ).toBeGreaterThan(residentRate('grain'))
}, 180_000)
