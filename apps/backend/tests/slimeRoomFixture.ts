import { vi } from 'vitest'

import type { NavigationService } from '../src/game/navigation'
import { GameRoom, type GameRoomOptions } from '../src/game/room'
import { createSlime } from '../src/game/spawns'
import * as worldSpawns from '../src/game/worldSpawns'

/** AI controller tests start with a known hostile, independent of pond encounter rolls. */
export function createSlimeTestRoom(
    locationId: string,
    navigation?: NavigationService,
    options?: GameRoomOptions
): GameRoom {
    const createEnemies = worldSpawns.createLocationEnemies
    const spawn = vi
        .spyOn(worldSpawns, 'createLocationEnemies')
        .mockImplementation((map, location, seed) => {
            const actors = createEnemies(map, location, seed)
            if (location.id === locationId) {
                const slime = createSlime(map, `_${location.id}`)
                worldSpawns.applyEncounterDifficulty(slime.character, location)
                actors.push(slime)
            }
            return actors
        })
    try {
        return new GameRoom(navigation, options)
    } finally {
        spawn.mockRestore()
    }
}
