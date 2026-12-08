import {
    CENTER_LOCATION_ID,
    FARM_PLOTS,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { satietyPoints } from '../src/game/characterHunger'
import { createItemInstance } from '../src/game/inventory'
import { advanceWorldCharacter } from '../src/game/roomCharacterMovement'
import {
    readWorkerActivity,
    recordWorkerActivity,
} from '../src/game/workerActivityState'
import { WorldMaps } from '../src/game/worldMaps'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'

it.each(['available', 'shortage'] as const)(
    'eats carried food outside town and resumes work with warehouse food %s',
    (supply) => {
        let now = 0
        const maps = new WorldMaps({ seed: 'fortifications-browser-2026' })
        const room = createCityTestRoom(maps.navigation(CENTER_LOCATION_ID), {
            worldMaps: maps,
            initialBellState: 'active',
            worldClock: () => now,
        })
        vi.spyOn(room, 'findVisibleTarget').mockReturnValue(undefined)
        try {
            // eslint-disable-next-line @typescript-eslint/dot-notation -- Drive the actual worker policy and movement.
            const frame = room['simulationFrame']()
            const worker = required(room.getCharacter('npc_farmer_1'))
            const controller = required(frame.controllers.get(worker.id))
            const plot = required(FARM_PLOTS[0])
            const pointMs = SATIETY_DURATION_MS / MAX_SATIETY
            worker.locationId = plot.locationId
            worker.position = { ...plot.position }
            worker.inventory.push(createItemInstance('food', 1, now))
            worker.satietyReserveMs = 25 * pointMs
            controller.update(worker, room, now)
            expect(satietyPoints(worker)).toBe(40)
            expect(
                worker.inventory.some(({ itemId }) => itemId === 'food')
            ).toBe(false)
            expect(worker.locationId).toBe(plot.locationId)

            const worksite = {
                kind: 'farm' as const,
                sourceId: plot.id,
                locationId: plot.locationId,
                position: plot.position,
            }
            recordWorkerActivity(
                worker,
                {
                    reason: 'working',
                    text: 'Harvesting',
                    intent: 'harvest',
                    worksite,
                },
                now
            )
            worker.satietyReserveMs = 35 * pointMs
            const yielding = new Set<string>()
            function tick() {
                now += 250
                controller.update(worker, room, now)
                advanceWorldCharacter(
                    worker,
                    { ...frame, now, deltaMs: 250 },
                    yielding
                )
            }
            function tickUntil(reached: () => boolean) {
                for (let step = 0; step < 600 && !reached(); step += 1) {
                    tick()
                }
                expect(reached()).toBe(true)
            }
            tickUntil(() => worker.locationId === CENTER_LOCATION_ID)
            now += 500
            controller.update(worker, room, now)
            expect(readWorkerActivity(worker)).toMatchObject({
                reason: 'break',
                intent: 'wait',
                worksite,
            })
            expect(worker.hasPath()).toBe(false)

            worker.satietyReserveMs = 25 * pointMs
            const { economy } = room.adventureForWorkers()
            if (supply === 'shortage') {
                const apples = required(
                    economy
                        .snapshot(CENTER_LOCATION_ID, now)
                        ?.rows.find(({ itemId }) => itemId === 'food')
                )
                expect(
                    economy.consumeWarehouseMaterials(
                        CENTER_LOCATION_ID,
                        { food: apples.stock },
                        now
                    )
                ).toBe(true)
                expect(economy.feedResidents([worker], now)).toEqual([])
                tickUntil(() => worker.locationId !== CENTER_LOCATION_ID)
                for (let step = 0; step < 12; step += 1) {
                    tick()
                }
                expect(worker.locationId).not.toBe(CENTER_LOCATION_ID)
                expect(
                    economy.depositWarehouseMaterials(
                        CENTER_LOCATION_ID,
                        [createItemInstance('bread', 1, now)],
                        'bread',
                        now
                    )
                ).toBe(true)
                tickUntil(() => worker.locationId === CENTER_LOCATION_ID)
            }
            expect(economy.feedResidents([worker], now)).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        kind: 'item_eat',
                        actorId: worker.id,
                    }),
                ])
            )
            now += 500
            controller.update(worker, room, now)
            expect(satietyPoints(worker)).toBeGreaterThan(35)
            expect(readWorkerActivity(worker)?.text).not.toBe(
                'Жду еды в городе.'
            )
        } finally {
            room.stop()
        }
    }
)
