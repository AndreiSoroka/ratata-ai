import {
    BAKED_ITEM_IDS,
    CENTER_LOCATION_ID,
    INVENTORY_CAPACITY,
    quoteMarketTrade,
    quoteMarketTradeBreakdown,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { cityBellFixture } from './cityBellFixture'
import { required } from './containerTestHelpers'

it.each(['silent', 'prepared'] as const)(
    'lets Mira sell only fresh food from the shared stock while the Bell is %s',
    (state) => {
        const f = cityBellFixture(state)
        const wallet = f.service.walletFor(f.actor.id)
        wallet.gold = 200
        const economy = f.service.economy
        const cityStock = required(economy.questInventory(CENTER_LOCATION_ID))
        cityStock.push(createItemInstance('bread'))
        f.actor.inventory.push(createItemInstance('bread'))
        const open = () =>
            f.service.interact(
                f.actor,
                f.mira.id,
                f.actors,
                f.navigation,
                f.clock.now,
                'shop'
            )
        open()
        const view = f.snapshot()
        expect(view.dialogue).toMatchObject({ marketSides: ['buy'] })
        expect(view.dialogue?.tradeBlockedReason).toBeUndefined()
        expect(view.market?.rows.map(({ itemId }) => itemId)).toEqual([
            'food',
            ...BAKED_ITEM_IDS,
        ])
        expect(
            view.market?.rows.every(({ sellPrice }) => sellPrice === null)
        ).toBe(true)

        const row = (itemId: 'bread' | 'wood' | 'food') =>
            required(
                economy
                    .snapshot(CENTER_LOCATION_ID, f.clock.now)
                    ?.rows.find((item) => item.itemId === itemId)
            )
        const trade = (
            requestId: string,
            itemId: 'bread' | 'wood' | 'food' = 'bread',
            side: 'buy' | 'sell' = 'buy',
            expectedTotal = required(quoteMarketTrade(row(itemId), side, 1))
        ) =>
            f.service.handleResult(
                f.actor,
                {
                    type: 'market_trade',
                    npcId: f.mira.id,
                    side,
                    itemId,
                    quantity: 1,
                    expectedTotal,
                    requestId,
                },
                f.actors,
                f.navigation,
                f.clock.now
            )

        expect(trade('sell-bread', 'bread', 'sell').accepted).toBe(false)
        expect(trade('buy-wood', 'wood').accepted).toBe(false)
        expect(trade('old-price', 'bread', 'buy', 1).accepted).toBe(false)
        f.actor.tags.add('city.blacklisted')
        expect(f.snapshot().dialogue?.tradeBlockedReason).toContain(
            'чёрном списке'
        )
        expect(trade('blacklisted').accepted).toBe(false)
        f.actor.tags.delete('city.blacklisted')
        const position = { ...f.mira.position }
        f.mira.position = { x: 8, y: 8 }
        expect(trade('unreachable').accepted).toBe(false)
        f.mira.position = position
        f.mira.alive = false
        expect(trade('dead').accepted).toBe(false)
        f.mira.alive = true

        const ownedBread = required(f.actor.inventory[0])
        f.actor.inventory.push(
            ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
                createItemInstance('wood')
            )
        )
        expect(trade('full-bag').accepted).toBe(false)
        f.actor.inventory.splice(0, f.actor.inventory.length, ownedBread)

        const bread = row('bread')
        const quote = required(quoteMarketTradeBreakdown(bread, 'buy', 1))
        const treasury = required(
            f.service.questFunding.wallet(CENTER_LOCATION_ID)
        )
        const initialTreasury = treasury.gold
        expect(trade('bread', 'bread', 'buy', quote.total).accepted).toBe(true)
        expect(trade('bread', 'bread', 'buy', quote.total)).toMatchObject({
            accepted: true,
            events: [],
        })
        expect(row('bread').stock).toBe(bread.stock - 1)
        expect(wallet.gold).toBe(200 - quote.total)
        expect(treasury.gold).toBe(initialTreasury + quote.tax)
        expect(countInventoryItem(f.actor.inventory, 'bread')).toBe(2)
        expect(trade('now-empty', 'bread', 'buy', quote.total).accepted).toBe(
            false
        )
        expect(trade('apple', 'food').accepted).toBe(true)
        if (state === 'prepared') {
            expect(f.ring().accepted).toBe(true)
            expect(f.snapshot().dialogue?.marketSides).toBeUndefined()
            expect(
                f
                    .snapshot()
                    .market?.rows.some(({ itemId }) => itemId === 'wood')
            ).toBe(true)
        }
    }
)
