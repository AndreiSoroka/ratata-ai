import { advanceCharacterSatiety } from './characterHunger'
import { cityStarvationDeath, isCityResident } from './deathCause'
import { spoilWorldFood } from './foodSpoilage'
import { accrueRoadSatiety } from './roadPrayerSatiety'
import type { SimulationContext } from './roomSimulation'

export function advanceRoomHunger({
    characters,
    now,
    onEvents,
    room,
    world,
}: SimulationContext): void {
    for (const source of characters.values()) {
        accrueRoadSatiety(source, now)
    }
    spoilWorldFood(characters.values(), world, room.realNow())
    const { cities, economy } = room.adventureForWorkers()
    for (const character of characters.values()) {
        const events = advanceCharacterSatiety(character, now, room, (mealAt) =>
            economy.feedResidentBeforeStarvation(character, mealAt)
        )
        if (events.length > 0) {
            const death = events.find((event) => event.kind === 'death')
            if (
                death?.eventId !== undefined &&
                cityStarvationDeath(character) !== undefined &&
                isCityResident(character)
            ) {
                cities.recordResidentStarvation(character, death.eventId, now)
            }
            onEvents(events)
        }
    }
}
