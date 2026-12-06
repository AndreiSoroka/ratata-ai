import type { GameCharacter } from './character'
import type { InventoryItemInstance } from './inventoryItems'
import type { GameRoom } from './room'
import type { WorldLocations } from './worldLocations'

export function spoilExpiredItem(
    item: InventoryItemInstance,
    now: number
): InventoryItemInstance {
    if (item.expiresAt === undefined || item.expiresAt > now) {
        return item
    }
    return { instanceId: item.instanceId, itemId: 'spoiled_food' }
}

export function spoilExpiredItems(
    items: InventoryItemInstance[],
    now: number
): InventoryItemInstance[] {
    return items.some(
        (item) => item.expiresAt !== undefined && item.expiresAt <= now
    )
        ? items.map((item) => spoilExpiredItem(item, now))
        : items
}

/** Preserve the bag object, including its capacity policy and outstanding reservations. */
export function spoilInventoryInPlace(
    items: InventoryItemInstance[],
    now: number
): void {
    const updated = spoilExpiredItems(items, now)
    if (updated !== items) {
        items.splice(0, items.length, ...updated)
    }
}

export function spoilWorldFood(
    actors: Iterable<GameCharacter>,
    world: WorldLocations,
    now: number
): void {
    for (const actor of actors) {
        spoilInventoryInPlace(actor.inventory, now)
    }
    for (const location of world.locations.values()) {
        location.inventory.spoilFood(now)
    }
}

export function spoilFoodAfterPause(
    room: GameRoom,
    actors: Iterable<GameCharacter>,
    world: WorldLocations
): void {
    const now = room.realNow()
    spoilWorldFood(actors, world, now)
    const { oven, economy } = room.adventureForWorkers()
    oven.spoilOutput(now)
    economy.updateFoodSpoilage()
    room.social.exchanges.update(room.gameplayNow())
}
