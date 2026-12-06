import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import { approachWorkshopObject } from './workerNavigation'

export function advanceSmithFurnace(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): 'unavailable' | 'approach' | 'started' {
    const furnace = room.adventureForWorkers().furnace
    const site = furnace.smithWorksite(actor)
    if (site === undefined) {
        return 'unavailable'
    }
    const navigation = room.navigationFor(actor)
    if (furnace.startSmith(actor, site, navigation, now)) {
        return 'started'
    }
    return approachWorkshopObject(actor, room, site, navigation)
        ? 'approach'
        : 'unavailable'
}
