import { advanceCharacterSatiety } from './characterHunger'
import { cityStarvationDeath, isCityResident } from './deathCause'
import { spoilWorldFood } from './foodSpoilage'
import { accrueRoadSatiety } from './roadPrayerSatiety'
import type { SimulationContext } from './roomSimulation'
import { rescueTraveler } from './travelMeals'

export function advanceRoomHunger({
    characters,
    companions,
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
        const events = advanceCharacterSatiety(
            character,
            now,
            room,
            (mealAt) => {
                const meal = economy.feedResidentBeforeStarvation(
                    character,
                    mealAt
                )
                return meal.length > 0
                    ? meal
                    : rescueTraveler(character, room, companions, mealAt)
            }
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
