import {
    isHerbItemId,
    ITEM_DEFINITIONS,
    type ItemId,
} from '@my-game-ratata/contracts'

import { type InventoryItemInstance, itemQuantity } from './inventoryItems'
import { reservedInventoryQuantity } from './rewardReservations'

const untrainedHerbBags = new WeakSet<readonly InventoryItemInstance[]>()

export function registerUntrainedBag(
    inventory: InventoryItemInstance[]
): InventoryItemInstance[] {
    untrainedHerbBags.add(inventory)
    return inventory
}

export function allowHerbStacks(inventory: InventoryItemInstance[]): void {
    untrainedHerbBags.delete(inventory)
}

export function inventoryStackSize(
    itemId: ItemId,
    destination: readonly InventoryItemInstance[]
): number {
    return untrainedHerbBags.has(destination) && isHerbItemId(itemId)
        ? 1
        : (ITEM_DEFINITIONS[itemId].maxStack ?? 1)
}

export function stackCandidates(
    plan: readonly InventoryItemInstance[],
    incoming: InventoryItemInstance,
    maxStack: number,
    destination: readonly InventoryItemInstance[]
): InventoryItemInstance[] {
    const { itemId, expiresAt } = incoming
    const herb = isHerbItemId(itemId)
    const candidates = plan.filter(
        (stack) =>
            stack.itemId === itemId &&
            itemQuantity(stack) < maxStack &&
            (!herb ||
                reservedInventoryQuantity(destination, stack.instanceId) === 0)
    )
    if (expiresAt !== undefined && candidates.length > 1) {
        const difference = (stack: InventoryItemInstance) =>
            stack.expiresAt === undefined
                ? Infinity
                : Math.abs(stack.expiresAt - expiresAt)
        // Stable sort preserves slot order on ties and never reorders the bag.
        candidates.sort((a, b) => difference(a) - difference(b))
    }
    return candidates
}
