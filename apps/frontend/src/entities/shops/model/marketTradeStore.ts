import {
    type AdventureSnapshot,
    MARKET_MAX_TRADE_QUANTITY,
    type MarketCatalogItemId,
    type MarketRow,
    type MarketSide,
    type MarketSnapshot,
    quoteMarketTradeBreakdown,
} from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import type { MarketTradeSelection } from './marketTradeSelection'

export function createMarketTradeStore(
    getMarket: () => MarketSnapshot,
    getGold: () => number,
    isBlocked: () => boolean | undefined,
    getInventory: () => AdventureSnapshot['marketInventory']
) {
    const side = ref<MarketSide>('buy')
    const quantity = ref(1)
    const quantityValid = ref(true)
    const units = (row: MarketRow) =>
        quantity.value * (side.value === 'buy' ? (row.lotSize ?? 1) : 1)
    const quotedRows = computed(() =>
        getMarket().rows.map((row) => ({
            row,
            inventory: getInventory()?.[row.itemId] ?? { owned: 0, sellable: 0 },
            maxBundles:
                side.value === 'buy' && row.buyPrice !== null && row.lotSize
                    ? Math.floor(MARKET_MAX_TRADE_QUANTITY / row.lotSize)
                    : undefined,
            quote:
                quantityValid.value &&
                (side.value === 'buy' ? row.buyPrice : row.sellPrice) !== null
                    ? quoteMarketTradeBreakdown(row, side.value, units(row))
                    : null,
        }))
    )

    function canTrade(
        itemId: MarketCatalogItemId,
        expectedTotal: number | null
    ): expectedTotal is number {
        return (
            !isBlocked() &&
            quantityValid.value &&
            expectedTotal !== null &&
            (side.value === 'sell'
                ? (getInventory()?.[itemId]?.sellable ?? 0) >= quantity.value
                : getGold() >= expectedTotal)
        )
    }

    function selectTrade(
        row: MarketRow,
        expectedTotal: number | null
    ): MarketTradeSelection | undefined {
        if (!canTrade(row.itemId, expectedTotal)) return undefined
        return { side: side.value, itemId: row.itemId, quantity: units(row), expectedTotal }
    }

    return { side, quantity, quantityValid, quotedRows, canTrade, selectTrade }
}
