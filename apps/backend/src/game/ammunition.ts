import {
    type ArrowItemId,
    arrowItemIds,
    isArrowItem,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { consumeInventoryPortion } from './inventory'
import {
    availableInventoryQuantity,
    availableItemQuantity,
} from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'

/** An explicit preference survives an empty bag. A snapshot never pins a choice. */
export function availableAmmunition(actor: GameCharacter) {
    const itemId =
        actor.combat.selectedArrow ??
        arrowItemIds.find(
            (id) => availableItemQuantity(actor.inventory, id) > 0
        )
    return itemId === undefined
        ? undefined
        : { itemId, quantity: availableItemQuantity(actor.inventory, itemId) }
}

export function selectAmmunition(
    actor: GameCharacter,
    instanceId: string,
    now: number
) {
    const item = actor.inventory.find(
        (entry) => entry.instanceId === instanceId
    )
    if (
        item === undefined ||
        !isArrowItem(item.itemId) ||
        !canPerformSkillAction(actor, now) ||
        actor.pendingAttack !== undefined ||
        availableInventoryQuantity(actor.inventory, instanceId) < 1
    ) {
        return { accepted: false, error: 'Стрелы недоступны.', events: [] }
    }
    actor.combat.selectedArrow = item.itemId
    return { accepted: true, error: null, events: [] }
}

export function consumeArrow(
    actor: GameCharacter,
    itemId: ArrowItemId
): boolean {
    const item = actor.inventory.find(
        (entry) =>
            entry.itemId === itemId &&
            availableInventoryQuantity(actor.inventory, entry.instanceId) > 0
    )
    if (
        item === undefined ||
        !consumeInventoryPortion(actor.inventory, item.instanceId)
    ) {
        return false
    }
    actor.combat.selectedArrow = itemId
    return true
}
