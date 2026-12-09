import type {
    AdventureDialogue,
    AdventureSnapshot,
    MarketSnapshot,
} from '@my-game-ratata/contracts'

import {
    isFoodOnlyShop,
    npcMarketItemAllowed,
    refreshTradeDialogue,
} from './adventureMarketAccess'
import type { AdventureTrading } from './adventureTrading'
import type { GameCharacter } from './character'
import { marketSellableQuantity } from './cityFoodStock'
import type { CityWorldState } from './cityWorldState'
import { countInventoryItem } from './inventory'

interface MarketContext {
    cities: CityWorldState
    trading: AdventureTrading
    locationId: string
    now: number
    realNow: number
}

export function adventureMarketView(
    { cities, trading, locationId, now, realNow }: MarketContext,
    currentDialogue: AdventureDialogue | null,
    player: GameCharacter | undefined,
    identified: boolean
): Pick<
    AdventureSnapshot,
    'market' | 'marketInventory' | 'cityDemand' | 'dialogue'
> {
    const cityReason = cities.tradeRefusal(locationId)
    const dialogue = currentDialogue === null ? null : { ...currentDialogue }
    const market = trading.snapshot(locationId, dialogue?.npcId, now)
    if (player !== undefined) {
        refreshTradeDialogue(
            player,
            dialogue,
            market?.source === 'debug' ? undefined : cityReason
        )
    }
    const foodOnly =
        player?.controllerKind === 'network_player' &&
        isFoodOnlyShop(locationId, dialogue?.npcId, cityReason)
    return {
        dialogue,
        ...marketView(market, dialogue, player, identified, realNow, foodOnly),
    }
}

function marketView(
    snapshot: MarketSnapshot | undefined,
    dialogue: AdventureDialogue | null,
    player: GameCharacter | undefined,
    identified: boolean,
    realNow: number,
    foodOnly: boolean
): Pick<AdventureSnapshot, 'market' | 'marketInventory' | 'cityDemand'> {
    if (snapshot === undefined || snapshot.source === 'debug') {
        return snapshot === undefined ? {} : { market: snapshot }
    }
    const merchantId = dialogue?.npcId
    const visibleRows = snapshot.rows.filter(
        ({ itemId }) => identified || itemId !== 'herbs'
    )
    const rows = visibleRows.flatMap((row) => {
        const buy = npcMarketItemAllowed(
            merchantId,
            row.itemId,
            'buy',
            foodOnly
        )
        const sell = npcMarketItemAllowed(
            merchantId,
            row.itemId,
            'sell',
            foodOnly
        )
        return buy || sell
            ? [
                  {
                      ...row,
                      buyPrice: buy ? row.buyPrice : null,
                      sellPrice: sell ? row.sellPrice : null,
                  },
              ]
            : []
    })
    const demandView =
        dialogue?.choices.some(({ id }) => id === 'city_report') === true
            ? { cityDemand: { ...snapshot, rows: visibleRows } }
            : {}
    const market = { ...snapshot, rows }
    if (player === undefined || dialogue?.canTrade !== true) {
        return { market, ...demandView }
    }
    return {
        market,
        ...demandView,
        marketInventory: Object.fromEntries(
            rows.map(({ itemId }) => [
                itemId,
                {
                    owned: countInventoryItem(player.inventory, itemId),
                    sellable: marketSellableQuantity(
                        player.inventory,
                        itemId,
                        realNow
                    ),
                },
            ])
        ),
    }
}
