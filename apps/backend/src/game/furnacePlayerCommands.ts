import {
    type AuthoredPhrase,
    type AuthoredTextKey,
    FURNACE_FUEL_OPTIONS,
    FURNACE_ITEM_IDS,
    type FurnaceFuel,
    type FurnaceInput,
    workshopItemNotice,
    workshopMaterialShortfall,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import { consumeInventoryItems } from './inventory'
import type { InventoryCosts } from './inventoryStacks'
import { setAuthoredNotice } from './notices'
import {
    availableItemQuantity,
    reservedInventoryQuantity,
} from './rewardReservations'

export function consumePlayerFurnaceMaterials(
    actor: GameCharacter,
    input: FurnaceInput,
    selectedFuel: FurnaceFuel
): AuthoredPhrase | AuthoredTextKey | undefined {
    const fuel = FURNACE_FUEL_OPTIONS[selectedFuel]
    if (input.kind === 'ore') {
        return consumeCosts(actor, { iron_ore: 1, ...fuel })
    }
    const found = actor.inventory.find(
        (item) =>
            item.instanceId === input.instanceId &&
            FURNACE_ITEM_IDS.some((id) => id === item.itemId)
    )
    if (found === undefined) {
        return 'furnace.itemUnavailable'
    }
    if (reservedInventoryQuantity(actor.inventory, found.instanceId) !== 0) {
        return workshopItemNotice('furnace.itemReserved', found.itemId)
    }
    const failure = consumeCosts(actor, fuel)
    if (failure !== undefined) {
        return failure
    }
    actor.inventory.splice(actor.inventory.indexOf(found), 1)
    return undefined
}

function consumeCosts(actor: GameCharacter, costs: InventoryCosts) {
    const shortage = workshopMaterialShortfall(
        'furnace.missingInput',
        costs,
        (itemId) => availableItemQuantity(actor.inventory, itemId)
    )
    if (shortage !== undefined) {
        return shortage
    }
    return consumeInventoryItems(actor.inventory, costs)
        ? undefined
        : ('workshop.inventoryUnavailable' as const)
}

export function acceptFurnaceCommand(
    state: PlayerAdventure,
    key: AuthoredTextKey
): AdventureActionResult {
    setAuthoredNotice(state, key)
    return { accepted: true, error: null, events: [] }
}
