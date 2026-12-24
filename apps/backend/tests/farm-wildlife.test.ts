import { CENTER_LOCATION_ID, FARM_LOCATION_ID } from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { seededRoll } from '../../../scripts/generate-dungeons.mjs'
import { countInventoryItem } from '../src/game/inventory'
import { GameRoom } from '../src/game/room'
import { roomTickMs } from '../src/game/worldClock'
import { WorldMaps } from '../src/game/worldMaps'
import { required } from './containerTestHelpers'

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

it.each([
    'grave-lifecycle-19',
    'worker-contact-1',
    'alpha',
    'fortifications-browser-2026',
])('lets the farmer harvest her first crop without a player on %s', (seed) => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    const roll = seededRoll(seed)
    vi.spyOn(Math, 'random').mockImplementation(() => roll(2 ** 32) / 2 ** 32)
    const worldMaps = new WorldMaps({ seed })
    let now = 0
    const room = new GameRoom(worldMaps.navigation(CENTER_LOCATION_ID), {
        worldMaps,
        worldClock: () => now,
        emptyWorldMode: 'always',
        npcIdentitySeed: seed,
        npcSpeechSeed: seed,
        // Isolate the initial pack from unrelated random pond encounters.
        pondSlimeRandom: () => 1,
    })
    try {
        const farmer = required(room.getCharacter('npc_farmer_1'))
        if (seed === 'grave-lifecycle-19' || seed === 'worker-contact-1') {
            const wolves = [...room.characterIds()]
                .map(room.getCharacter)
                .filter(
                    (actor) =>
                        actor?.locationId === FARM_LOCATION_ID &&
                        actor.archetype === 'wolf'
                )
            expect(wolves).toHaveLength(2)
        }
        const farm = () =>
            room.adventureForWorkers().farmSnapshot(FARM_LOCATION_ID, now)
        const ripe = required(farm().find((plot) => plot.phase === 'ripe'))
        const grain = () => countInventoryItem(farmer.inventory, 'grain')
        const request = () => room.workerRequests.forWorker(farmer.id)
        expect(farmer.locationId).toBe(CENTER_LOCATION_ID)
        expect(grain()).toBe(0)
        room.start()
        // Step the ordinary room loop at its supported maximum movement delta.
        while (now < 45_000 && grain() === 0 && request() === null) {
            now += 250
            vi.advanceTimersByTime(roomTickMs)
        }
        expect(request()).toBeNull()
        expect(farmer.locationId).toBe(FARM_LOCATION_ID)
        expect(farm().find((plot) => plot.id === ripe.id)?.phase).toBe('bare')
        expect(grain()).toBeGreaterThan(0)
    } finally {
        room.stop()
    }
})
