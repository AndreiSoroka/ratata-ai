import { type GameEventPayload, isEdibleItem } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import type { CityState } from './cityEconomyStock'
import { isCityResident } from './deathCause'
import {
    eatEmergencyRation,
    eatFoodFromInventory,
    firstFreshFood,
} from './foodRecovery'
import { canPerformSkillAction } from './skillProgression'

export function isHungryCityResident(
    actor: GameCharacter,
    now: number
): boolean {
    return (
        isCityResident(actor) &&
        satietyNeedsFood(actor) &&
        canPerformSkillAction(actor, now)
    )
}

export function rescueCityResident(
    city: CityState,
    actor: GameCharacter,
    now: number,
    realNow: number
): GameEventPayload[] {
    return isCityResident(actor) && satietyNeedsFood(actor)
        ? eatResidentPortion(actor, city, now, realNow, eatEmergencyRation)
        : []
}

export function feedCityResidents(
    city: CityState,
    hungry: GameCharacter[],
    now: number,
    realNow: number
): GameEventPayload[] {
    const events: GameEventPayload[] = []
    let remaining = hungry
    while (remaining.length > 0) {
        remaining.sort((first, second) => {
            const difference = first.satietyReserveMs - second.satietyReserveMs
            return difference === 0
                ? first.id.localeCompare(second.id)
                : difference
        })
        const next: GameCharacter[] = []
        for (const actor of remaining) {
            const meal = eatResidentPortion(actor, city, now, realNow)
            if (meal.length > 0 && satietyNeedsFood(actor)) {
                next.push(actor)
            }
            events.push(...meal)
        }
        remaining = next
    }
    return events
}

function eatResidentPortion(
    actor: GameCharacter,
    city: CityState,
    now: number,
    realNow: number,
    eat = eatFoodFromInventory
): GameEventPayload[] {
    const ownFood = firstFreshFood(actor.inventory, realNow)
    if (ownFood !== undefined) {
        return eat(actor, actor.inventory, ownFood.instanceId, now, realNow)
    }
    const food = firstFreshFood(city.inventory, realNow)
    if (food === undefined || !isEdibleItem(food.itemId)) {
        return []
    }
    const meal = eat(actor, city.inventory, food.instanceId, now, realNow)
    if (meal.length > 0) {
        city.revision += 1
        city.history.push({
            at: now,
            itemId: food.itemId,
            quantity: 1,
            kind: 'consumption',
        })
    }
    return meal
}
