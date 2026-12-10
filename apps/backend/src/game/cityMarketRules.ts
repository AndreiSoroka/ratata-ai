import {
    authoredPhrase,
    type AuthoredTextKey,
    isEdibleItem,
    type MarketCatalogItemId,
    type MarketClientMessage,
    type MarketRow,
    quoteMarketTradeBreakdown,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import {
    isCartographySupply,
    isNewCartographySupply,
} from './cartographySupplies'
import type { GameCharacter } from './character'
import type { MarketResult } from './cityEconomy'
import {
    type CityState,
    recordWarehouseDelivery,
    transferQuantity,
} from './cityEconomyStock'
import {
    earliestExpiryFirst,
    isFoodFreshEnoughForSale,
    marketSellableQuantity,
} from './cityFoodStock'
import { spoilInventoryInPlace } from './foodSpoilage'
import { knowsHerbalism } from './herbalism'
import type { InventoryItemInstance } from './inventory'
import { resetMartyrStreak } from './martyr'
import type { QuestFunding } from './questFunding'
import { availableGold } from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'

export function marketTradeRefusal(
    actor: GameCharacter,
    itemId: MarketCatalogItemId,
    now: number
): AuthoredTextKey | undefined {
    if (!canPerformSkillAction(actor, now)) {
        return 'trade.unavailable'
    }
    return itemId === 'herbs' && !knowsHerbalism(actor)
        ? 'trade.herbKnowledgeRequired'
        : undefined
}

export function rejected(key: AuthoredTextKey): MarketResult {
    const { text, textMessage } = authoredPhrase(key)
    return { accepted: false, error: text, errorMessage: textMessage }
}

type MarketTrade = Extract<MarketClientMessage, { type: 'market_trade' }>

export function tradeCityStock(context: {
    actor: GameCharacter
    wallet: PlayerAdventure
    message: MarketTrade
    city: CityState
    row: MarketRow
    funding: QuestFunding
    now: number
    realNow: number
}): MarketResult {
    const { actor, wallet, message, city, row, funding, now, realNow } = context
    const { itemId, quantity } = message
    const buying = message.side === 'buy'
    if (!buying && isEdibleItem(itemId)) {
        spoilInventoryInPlace(actor.inventory, realNow)
        if (
            marketSellableQuantity(actor.inventory, itemId, realNow) < quantity
        ) {
            return rejected('trade.freshFoodRequired')
        }
    }
    const plan = prepareTrade(wallet, message, row, funding, actor.locationId)
    if (typeof plan === 'string') {
        return rejected(plan)
    }
    const source = buying ? city.inventory : actor.inventory
    const destination = buying ? actor.inventory : city.inventory
    if (
        !transferQuantity(
            source,
            destination,
            itemId,
            quantity,
            buying ? undefined : Infinity,
            marketCandidates(source, message, realNow)
        )
    ) {
        return rejected(buying ? 'trade.bagFull' : 'trade.itemMissing')
    }
    resetMartyrStreak(actor)
    wallet.gold += buying ? -plan.total : plan.total
    plan.creditTax()
    if (buying) {
        city.revision += 1
    } else {
        recordWarehouseDelivery(city, itemId, quantity, now)
    }
    return { accepted: true, error: null }
}

function marketCandidates(
    source: InventoryItemInstance[],
    { side, itemId }: MarketTrade,
    realNow: number
): InventoryItemInstance[] {
    if (isCartographySupply(itemId)) {
        return source.filter(isNewCartographySupply)
    }
    if (!isEdibleItem(itemId)) {
        return source
    }
    const stock = source.filter((item) => item.itemId === itemId)
    return side === 'buy'
        ? stock.sort((first, second) => earliestExpiryFirst(second, first))
        : stock.filter((item) => isFoodFreshEnoughForSale(item, realNow))
}

function prepareTrade(
    wallet: PlayerAdventure,
    message: Extract<MarketClientMessage, { type: 'market_trade' }>,
    row: MarketRow,
    funding: QuestFunding,
    cityId: string
): { total: number; creditTax: () => void } | AuthoredTextKey {
    const quote = quoteMarketTradeBreakdown(row, message.side, message.quantity)
    if (quote === null) {
        return message.side === 'buy'
            ? 'trade.quantityUnavailable'
            : 'trade.cityDemandTooLow'
    }
    const { total } = quote
    if (total !== message.expectedTotal) {
        return 'trade.priceChanged'
    }
    if (message.side === 'buy' && availableGold(wallet) < total) {
        return 'trade.notEnoughGold'
    }
    if (message.side === 'sell' && !Number.isSafeInteger(wallet.gold + total)) {
        return 'trade.walletFull'
    }
    const creditTax = funding.tradeTaxCredit(cityId, quote.tax)
    return creditTax === undefined
        ? 'trade.taxUnavailable'
        : { total, creditTax }
}
