import type { ItemInstanceSnapshot } from '@my-game-ratata/contracts'

import { itemName } from '@/shared/lib/i18n'

import { itemFreshnessLabel } from './itemFreshness'

type ItemLabelData = Omit<ItemInstanceSnapshot, 'instanceId'>

export function itemStackLabel(item: ItemLabelData): string {
    const quantity = item.quantity ?? 1
    const name = itemName(item.itemId)
    return quantity > 1 ? `${name} × ${String(quantity)}` : name
}

export function itemTooltip(item: ItemLabelData, realTime?: number): string {
    return [itemStackLabel(item), itemFreshnessLabel(item, realTime)].filter(Boolean).join(' · ')
}
