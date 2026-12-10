import {
    BAKED_ITEM_IDS,
    CENTER_LOCATION_ID,
    DEBUG_MERCHANT_ID,
    type ItemId,
    itemIds,
    type MarketClientMessage,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { countInventoryItem } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { NavigationService } from '../src/game/navigation'
import { cityActor } from './cityBellFixture'

const boneOrder = {
    type: 'market_trade',
    npcId: DEBUG_MERCHANT_ID,
    side: 'buy',
    itemId: 'bone',
    quantity: 2,
    expectedTotal: 0,
    requestId: 'supply-1',
} as const

function setup(debugMerchant: boolean) {
    const now = 1000
    const adventure = new AdventureService({
        debugMerchant,
        now: () => now,
        resourceNodes: [],
        worldObjects: [],
    })
    adventure.initializeCities({
        seed: 'debug-merchant',
        initialBellState: debugMerchant ? 'silent' : 'active',
    })
    const nav = new NavigationService({
        id: CENTER_LOCATION_ID,
        width: 25,
        height: 25,
        tileWidth: 16,
        tileHeight: 16,
        solidLayerNames: ['solid'],
        solid: Array<boolean>(625).fill(false),
    })
    const actor = cityActor('player')
    const merchant = cityActor(DEBUG_MERCHANT_ID, 'scripted')
    merchant.position.x += 32
    const regular = cityActor('npc_merchant_1', 'scripted')
    regular.position.x -= 32
    const characters = [actor, merchant, regular]
    return {
        actor,
        merchant,
        regular,
        interact: (npcId = merchant.id) =>
            adventure.interactResult(
                actor,
                npcId,
                characters,
                nav,
                now,
                'shop'
            ),
        trade: (message: MarketClientMessage) =>
            adventure.handleResult(actor, message, characters, nav, now),
        snapshot: () =>
            adventure.snapshot(actor.id, actor.locationId, actor, now),
        cityStock: () => adventure.economy.snapshot(CENTER_LOCATION_ID, now),
    }
}

it('offers free supplies before the bell while keeping food in finite stocks', () => {
    const f = setup(true)
    const cityStock = f.cityStock()
    expect(f.interact().accepted).toBe(true)
    const view = f.snapshot()
    expect(view.cityState?.bellState).toBe('silent')
    expect(view.dialogue?.tradeBlockedReason).toBeUndefined()
    expect(view.dialogue?.marketSides).toEqual(['buy'])
    expect(view.market?.source).toBe('debug')
    const finiteFoodIds = ['food', ...BAKED_ITEM_IDS, 'spoiled_food'] as const
    const unavailableIds = [...finiteFoodIds, 'cartographic_map'] as const
    const unavailable = new Set<ItemId>(unavailableIds)
    expect(view.market?.rows.map(({ itemId }) => itemId)).toEqual(
        itemIds.filter((itemId) => !unavailable.has(itemId))
    )
    for (const itemId of unavailableIds) {
        expect(
            f.trade({
                ...boneOrder,
                itemId,
                requestId: `unavailable-${itemId}`,
            }).accepted
        ).toBe(false)
    }
    expect(
        view.market?.rows.every(
            ({ buyPrice, sellPrice }) => buyPrice === 0 && sellPrice === null
        )
    ).toBe(true)
    expect(parseClientMessage(JSON.stringify(boneOrder)).message).toEqual(
        boneOrder
    )
    expect(f.trade(boneOrder)).toMatchObject({
        accepted: true,
        events: [{ kind: 'item_pickup', actorId: f.actor.id, itemId: 'bone' }],
    })
    expect(f.trade(boneOrder)).toMatchObject({ accepted: true, events: [] })
    expect(f.trade({ ...boneOrder, quantity: 3 }).accepted).toBe(false)
    expect(f.trade({ ...boneOrder, requestId: 'supply-2' }).accepted).toBe(true)
    expect(countInventoryItem(f.actor.inventory, 'bone')).toBe(4)
    expect(f.snapshot().gold).toBe(0)
    expect(f.snapshot().market).toEqual(view.market)
    expect(f.cityStock()).toEqual(cityStock)

    expect(f.interact(f.regular.id).accepted).toBe(true)
    expect(f.snapshot().dialogue?.tradeBlockedReason).toContain('Колокол')
    expect(f.snapshot().market?.source).toBeUndefined()
})

it('enforces access, the quoted price, and atomic bag capacity', () => {
    const f = setup(true)
    expect(f.trade({ ...boneOrder, expectedTotal: 1 }).accepted).toBe(false)
    expect(
        f.trade({ ...boneOrder, requestId: 'sell', side: 'sell' }).accepted
    ).toBe(false)
    expect(
        f.trade({ ...boneOrder, requestId: 'too-many', quantity: 100 }).accepted
    ).toBe(false)
    f.actor.tags.add('city.blacklisted')
    expect(f.trade({ ...boneOrder, requestId: 'blacklisted' }).accepted).toBe(
        false
    )
    f.actor.tags.delete('city.blacklisted')
    f.merchant.position.x += 240
    expect(f.trade({ ...boneOrder, requestId: 'out-of-reach' }).accepted).toBe(
        false
    )
    expect(countInventoryItem(f.actor.inventory, 'bone')).toBe(0)
    expect(f.snapshot().gold).toBe(0)
})

it('keeps the debug catalogue behind the server option even when given a matching NPC', () => {
    const f = setup(false)
    expect(f.interact().accepted).toBe(false)
    expect(f.trade(boneOrder).accepted).toBe(false)
    expect(
        f.snapshot().market?.rows.some(({ itemId }) => itemId === 'bone')
    ).toBe(false)
    expect(
        parseClientMessage(
            JSON.stringify({ ...boneOrder, npcId: f.regular.id })
        ).error
    ).toBeDefined()
    expect(
        parseClientMessage(
            JSON.stringify({ ...boneOrder, itemId: 'unknown_herb' })
        ).error
    ).toBeDefined()
})
