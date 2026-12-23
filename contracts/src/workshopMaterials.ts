import { authoredMessage, authoredPhrase } from './authoredText'
import { ITEM_DEFINITIONS, type ItemId } from './inventory'
import type { ItemInstanceSnapshot } from './inventoryTypes'
import type { LocalizedMessage } from './locales'

type MaterialNotice =
    'notice.noMaterials' | 'oven.missingIngredients' | 'furnace.missingInput'
type ItemNotice = 'oven.recipeLocked' | 'furnace.itemReserved'

function itemLabel(itemId: ItemId): LocalizedMessage {
    return { key: `game.item.${itemId}` }
}

export function workshopItemNotice(key: ItemNotice, itemId: ItemId) {
    return authoredPhrase(
        key,
        { item: ITEM_DEFINITIONS[itemId].name },
        { item: itemLabel(itemId) }
    )
}

export function workshopMaterialShortfall(
    key: MaterialNotice,
    costs: Partial<Record<ItemId, number>>,
    availableQuantity: (itemId: ItemId) => number
) {
    let items: LocalizedMessage | undefined
    for (const [itemId, required] of Object.entries(costs) as Array<
        [ItemId, number]
    >) {
        const quantity = required - availableQuantity(itemId)
        if (quantity <= 0) {
            continue
        }
        const next = authoredMessage('workshop.materialAmount', {
            item: ITEM_DEFINITIONS[itemId].name,
            quantity,
        })
        next.messageParams = { item: itemLabel(itemId) }
        items =
            items === undefined
                ? next
                : {
                      ...authoredMessage('workshop.materialList'),
                      messageParams: { previous: items, next },
                  }
    }
    return items === undefined
        ? undefined
        : authoredPhrase(key, undefined, { items })
}

export function spendableItemQuantity(item: ItemInstanceSnapshot): number {
    return item.spendableQuantity ?? item.quantity ?? 1
}

export function spendableItemCounts(
    inventory: readonly ItemInstanceSnapshot[]
) {
    const counts = new Map<ItemId, number>()
    for (const item of inventory) {
        const { itemId } = item
        counts.set(
            itemId,
            (counts.get(itemId) ?? 0) + spendableItemQuantity(item)
        )
    }
    return counts
}
