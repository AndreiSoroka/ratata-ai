import {
    ITEM_DEFINITIONS,
    type ItemId,
    type ItemInstanceSnapshot,
    MAX_SATIETY,
} from '@my-game-ratata/contracts'

import { itemName, tGame } from '@/shared/lib/i18n'

import { itemFreshnessLabel, itemIsFresh } from './itemFreshness'

type ItemLabelData = Omit<ItemInstanceSnapshot, 'instanceId'>

export function itemStackLabel(item: ItemLabelData): string {
    const quantity = item.quantity ?? 1
    const name = itemName(item.itemId)
    return quantity > 1 ? `${name} × ${String(quantity)}` : name
}

export function itemTooltip(item: ItemLabelData, realTime?: number): string {
    return [
        itemStackLabel(item),
        itemFreshnessLabel(item, realTime),
        itemIsFresh(item, realTime) && itemSatietyLabel(item.itemId),
    ]
        .filter(Boolean)
        .join(' · ')
}

export function itemSatietyLabel(itemId: ItemId): string | undefined {
    const amount = ITEM_DEFINITIONS[itemId].restoreSatiety
    if (amount === undefined) return
    return amount >= MAX_SATIETY
        ? tGame('game.character.foodFullSatiety')
        : tGame('game.character.foodSatiety', { amount })
}
