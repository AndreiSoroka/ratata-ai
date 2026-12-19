import type { Vector2 } from '@my-game-ratata/contracts'

import { planAssetSettlement } from './assetSettlement'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import { isCityResident } from './deathCause'
import { isFreshFood } from './foodRecovery'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { availableInventoryQuantity } from './rewardReservations'
import type { ScenarioLedger } from './scenarioLedger'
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
    ledger: ScenarioLedger,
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
    const items = []
    let total = 0
    for (const item of actor.inventory) {
        if (item.itemId !== 'food' || !isFreshFood(item, realNow)) {
            continue
        }
        const quantity = Math.min(
            ledger.quantity(item),
            availableInventoryQuantity(actor.inventory, item.instanceId)
        )
        if (quantity > 0) {
            items.push({ instanceId: item.instanceId, quantity })
            total += quantity
        }
    }
    if (
        stock === undefined ||
        total === 0 ||
        planAssetSettlement({
            items: [
                { from: actor.inventory, to: stock, items, capacity: Infinity },
            ],
            gold: [],
        })?.commit() !== true
    ) {
        return false
    }
    ledger.reconcile(actor.inventory)
    economy.recordQuestDelivery(actor.locationId, 'food', total, now)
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
