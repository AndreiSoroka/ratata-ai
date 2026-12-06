import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import { approachWorkshopObject } from './workerNavigation'

export function advanceBakerOven(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    const { oven, economy, cities } = room.adventureForWorkers()
    const locationId = actor.spawnLocationId
    const site = oven.findOven(locationId, `${locationId}:oven:bakery`)
    if (
        site === undefined ||
        cities.tradeRefusal(locationId) !== undefined ||
        !oven.isAvailable(site.id) ||
        !economy.bakery.available(actor, now)
    ) {
        return false
    }
    const navigation = room.navigationFor(actor)
    return (
        economy.bakery.start(actor, oven, site, navigation, now) ||
        approachWorkshopObject(actor, room, site, navigation)
    )
}
