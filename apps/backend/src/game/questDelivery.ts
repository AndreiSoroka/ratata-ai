import {
    type ExchangeItemQuantity,
    isHerbItemId,
    type ItemId,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { knowsHerbalism } from './herbalism'
import {
    availableInventoryQuantity,
    availableItemQuantity,
} from './rewardReservations'

export function availableQuestDeliveryQuantity(
    actor: GameCharacter | undefined,
    itemId: ItemId
): number {
    if (
        actor === undefined ||
        (isHerbItemId(itemId) && !knowsHerbalism(actor))
    ) {
        return 0
    }
    return availableItemQuantity(actor.inventory, itemId)
}

/** Repeated objectives must not select the same units twice. */
export function selectDelivery(
    actor: GameCharacter,
    itemId: ItemId,
    quantity: number,
    selected = new Map<string, number>()
): ExchangeItemQuantity[] | undefined {
    if (availableQuestDeliveryQuantity(actor, itemId) < quantity) {
        return undefined
    }
    const items: ExchangeItemQuantity[] = []
    let remaining = quantity
    for (const item of actor.inventory) {
        if (item.itemId !== itemId) {
            continue
        }
        const { instanceId } = item
        const used = selected.get(instanceId) ?? 0
        const free =
            availableInventoryQuantity(actor.inventory, instanceId) - used
        const amount = Math.min(remaining, free)
        if (amount > 0) {
            items.push({ instanceId, quantity: amount })
            selected.set(instanceId, used + amount)
            remaining -= amount
            if (remaining === 0) {
                return items
            }
        }
    }
    return undefined
}
