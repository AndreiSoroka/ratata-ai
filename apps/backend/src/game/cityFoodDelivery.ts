import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import { transferQuantity } from './cityEconomyStock'
import { isCityResident } from './deathCause'
import { isFreshFood } from './foodRecovery'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { availableInventoryQuantity } from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'

export function cityFoodDropOff(
    navigation: NavigationService
): Vector2 | undefined {
    return (
        navigation.grid.cityAnchors?.['supply.food'] ??
        navigation.grid.buildings?.find(({ kind }) => kind === 'shop')?.entry
    )
}

export function deliverCityApples(
    actor: GameCharacter,
    instanceIds: readonly string[],
    navigation: NavigationService,
    economy: CityEconomyService,
    now: number,
    realNow: number
): boolean {
    if (
        !isCityResident(actor) ||
        !canPerformSkillAction(actor, now) ||
        !canDeliverCityApples(actor, navigation)
    ) {
        return false
    }
    const stock = economy.questInventory(actor.locationId)
    const apples = actor.inventory.filter(
        (item) =>
            item.itemId === 'food' &&
            instanceIds.includes(item.instanceId) &&
            isFreshFood(item, realNow) &&
            availableInventoryQuantity(actor.inventory, item.instanceId) > 0
    )
    if (
        stock === undefined ||
        !transferQuantity(
            actor.inventory,
            stock,
            'food',
            apples.length,
            Infinity,
            apples
        )
    ) {
        return false
    }
    economy.recordQuestDelivery(actor.locationId, 'food', apples.length, now)
    return true
}

export function canDeliverCityApples(
    actor: Pick<GameCharacter, 'position'>,
    navigation: NavigationService
): boolean {
    const point = cityFoodDropOff(navigation)
    return (
        point !== undefined &&
        distance(actor.position, point) <= 32 &&
        navigation.hasLineOfSight(actor.position, point)
    )
}
