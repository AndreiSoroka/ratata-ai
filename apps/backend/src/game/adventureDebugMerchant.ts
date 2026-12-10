import {
    ITEM_DEFINITIONS,
    itemIds,
    MARKET_MAX_TRADE_QUANTITY,
    type MarketClientMessage,
    type MarketRow,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { rejected } from './cityMarketRules'
import { addInventoryItems, createItemInstance } from './inventory'
import { resetMartyrStreak } from './martyr'

export const debugMarketRows: MarketRow[] = itemIds
    .filter(
        (itemId) =>
            ITEM_DEFINITIONS[itemId].shelfLifeMs === undefined &&
            itemId !== 'spoiled_food' &&
            itemId !== 'cartographic_map'
    )
    .map((itemId) => ({
        itemId,
        label: ITEM_DEFINITIONS[itemId].name,
        stock: MARKET_MAX_TRADE_QUANTITY,
        capacity: MARKET_MAX_TRADE_QUANTITY,
        target: MARKET_MAX_TRADE_QUANTITY,
        basePrice: 0,
        fixedPrice: true,
        buyPrice: 0,
        sellPrice: null,
        consumptionPer10Minutes: 0,
        deliveredLast10Minutes: 0,
        consumedLast10Minutes: 0,
        spoiledLast10Minutes: 0,
    }))

export function takeDebugItem(
    actor: GameCharacter,
    message: Extract<MarketClientMessage, { type: 'market_trade' }>
) {
    const row = debugMarketRows.find(({ itemId }) => itemId === message.itemId)
    if (
        row === undefined ||
        quoteMarketTrade(row, message.side, message.quantity) === null
    ) {
        return rejected('trade.itemOrQuantityUnavailable')
    }
    if (message.expectedTotal !== row.buyPrice) {
        return rejected('trade.priceChanged')
    }
    if (
        !addInventoryItems(actor.inventory, [
            createItemInstance(message.itemId, message.quantity),
        ])
    ) {
        return rejected('trade.bagFull')
    }
    resetMartyrStreak(actor)
    return { accepted: true, error: null }
}
