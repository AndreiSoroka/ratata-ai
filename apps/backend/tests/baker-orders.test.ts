import {
    type AdventureClientMessage,
    BAKED_ITEM_DEFINITIONS,
    BAKER_NPC_ID,
    type BakeryMarketItemId,
    CENTER_LOCATION_ID,
    COOKING_BASE_DURATION_MS,
    COOKING_STARS,
    DEBUG_MERCHANT_ID,
    type ItemId,
    type MarketCatalogItemId,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { initializeNpcProgression } from '../src/game/npcProgression'
import type { WorldObjectDefinition } from '../src/game/worldObjectData'
import { required } from './craft-order-fixture'

const ovenId = `${CENTER_LOCATION_ID}:oven:bakery`

function fixture(ovenRandom = () => 0) {
    let gameNow = 0
    let wallNow = 1_000_000
    let request = 0
    const site: WorldObjectDefinition = {
        id: ovenId,
        kind: 'oven',
        name: 'Oven',
        text: '',
        locationId: CENTER_LOCATION_ID,
        bounds: { x: 32, y: 32, width: 16, height: 16 },
    }
    const service = new AdventureService({
        now: () => gameNow,
        realNow: () => wallNow,
        ovenRandom,
        worldObjects: [site],
        resourceNodes: [],
        debugMerchant: true,
    })
    const navigation = new NavigationService({
        id: 'bakery',
        width: 20,
        height: 20,
        tileWidth: 16,
        tileHeight: 16,
        solidLayerNames: [],
        solid: Array<boolean>(400).fill(false),
    })
    const make = (id: string, scripted: boolean) =>
        new GameCharacter({
            id,
            nickname: id,
            archetype: 'human',
            controllerKind: scripted ? 'scripted' : 'network_player',
            faction: 'peaceful',
            spawnPosition: { x: 24, y: 40 },
        })
    const baker = make(BAKER_NPC_ID, true)
    initializeNpcProgression(baker)
    const buyer = make('buyer', false)
    const merchant = make('npc_merchant_1', true)
    const debugMerchant = make(DEBUG_MERCHANT_ID, true)
    const characters = [baker, buyer, merchant, debugMerchant]
    const { economy } = service
    const warehouse = required(economy.questInventory(CENTER_LOCATION_ID))
    const act = (message: AdventureClientMessage) =>
        service.handleResult(buyer, message, characters, navigation, gameNow)
    const wallet = service.walletFor(buyer.id)
    wallet.gold = 20
    const row = (itemId: ItemId) =>
        required(
            economy
                .snapshot(CENTER_LOCATION_ID, gameNow)
                ?.rows.find((entry) => entry.itemId === itemId)
        )
    const stock = (itemId: ItemId) => row(itemId).stock
    const order = () =>
        required(economy.customerOrders.snapshot(buyer.id).at(-1))
    const tick = (at = gameNow + COOKING_BASE_DURATION_MS) => {
        wallNow += at - gameNow
        gameNow = at
        service.update(gameNow, () => navigation, characters)
    }
    const start = () =>
        economy.bakery.start(baker, service.oven, site, navigation, gameNow)
    const place = (itemId: BakeryMarketItemId = 'bread') =>
        act({
            type: 'craft_order_place',
            npcId: baker.id,
            itemId,
            expectedTotal: row(itemId).basePrice,
            requestId: `place-${String(++request)}`,
        })
    const claim = () =>
        act({
            type: 'craft_order_claim',
            npcId: baker.id,
            orderId: order().id,
            expectedRemaining: order().remaining,
            requestId: `claim-${String(++request)}`,
        })
    const trade = (
        npcId: string,
        itemId: MarketCatalogItemId = 'bread',
        side: 'buy' | 'sell' = 'buy',
        expectedTotal = 4
    ) =>
        act({
            type: 'market_trade',
            npcId,
            itemId,
            side,
            quantity: 1,
            expectedTotal,
            requestId: `trade-${String(++request)}`,
        })
    return {
        service,
        economy,
        baker,
        buyer,
        merchant,
        debugMerchant,
        warehouse,
        stock,
        order,
        tick,
        start,
        place,
        claim,
        trade,
        wallet,
        setWallNow: (at: number) => {
            wallNow = at
        },
        wallNow: () => wallNow,
        gameNow: () => gameNow,
    }
}

it('bakes finite fresh stock from warehouse grain and sells only through Elisey', () => {
    const f = fixture(() => 0.89)
    expect(f.stock('bread')).toBe(0)
    expect(f.start()).toBe(true)
    expect(f.start()).toBe(false)
    expect(f.stock('grain')).toBe(3)
    expect(f.stock('bread')).toBe(0)
    f.tick(COOKING_BASE_DURATION_MS - 1)
    expect(f.stock('bread')).toBe(0)
    f.tick(COOKING_BASE_DURATION_MS)
    const loaf = required(f.warehouse.find(({ itemId }) => itemId === 'bread'))
    expect(loaf.expiresAt).toBe(
        f.wallNow() + BAKED_ITEM_DEFINITIONS.bread.shelfLifeMs
    )
    expect(countInventoryItem(f.baker.inventory, 'bread')).toBe(0)
    expect(f.trade(f.merchant.id).accepted).toBe(false)
    expect(f.trade(f.debugMerchant.id).accepted).toBe(false)
    expect(f.trade(f.baker.id, 'bread', 'sell').accepted).toBe(false)
    expect(f.trade(f.baker.id).accepted).toBe(true)
    expect(f.buyer.inventory).toContainEqual(loaf)
    expect(f.wallet.gold).toBe(16)
    expect(f.stock('bread')).toBe(0)
    f.warehouse.splice(0, f.warehouse.length)
    expect(f.start()).toBe(false)
})

it('keeps a paid batch reserved through recoverable death and departure and claims one real loaf', () => {
    const f = fixture()
    expect(f.place().accepted).toBe(true)
    expect(f.wallet.gold).toBe(18)
    expect(f.economy.startNextWork(f.baker, 0)).toBeUndefined()
    expect(f.start()).toBe(true)
    expect(f.order().status).toBe('in_oven')
    expect(f.order().batchId).toBeTypeOf('string')
    const home = f.baker.locationId
    f.baker.locationId = 'map-2-1'
    f.baker.alive = false
    f.economy.reconcileWorkOrder(f.baker)
    f.tick()
    expect(f.order().status).toBe('ready')
    expect(f.stock('bread')).toBe(0)
    f.baker.locationId = home
    f.baker.alive = true
    expect(f.claim().accepted).toBe(true)
    expect(f.claim().accepted).toBe(false)
    expect(f.wallet.gold).toBe(16)
    expect(countInventoryItem(f.buyer.inventory, 'bread')).toBe(1)
})

it('refunds the deposit exactly once at the third burnt paid batch', () => {
    const f = fixture(() => 0.99)
    f.warehouse.push(createItemInstance('grain', 3))
    expect(f.place().accepted).toBe(true)
    const attempts = new Set<string>()
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        expect(f.start()).toBe(true)
        attempts.add(required(f.order().batchId))
        f.tick()
        expect(f.wallet.gold).toBe(attempt === 3 ? 20 : 18)
    }
    expect(attempts.size).toBe(3)
    expect(f.stock('grain')).toBe(0)
    expect(f.order()).toMatchObject({
        status: 'cancelled',
        depositRefunded: true,
    })
    f.tick()
    expect(f.wallet.gold).toBe(20)
    expect(f.start()).toBe(false)
})

it('refunds an expired paid order at the wall deadline and disposes its output', () => {
    const f = fixture()
    expect(f.place().accepted).toBe(true)
    expect(f.start()).toBe(true)
    f.tick()
    const expiresAt = f.wallNow() + BAKED_ITEM_DEFINITIONS.bread.shelfLifeMs
    f.setWallNow(expiresAt - 1)
    f.economy.updateFoodSpoilage()
    expect(f.order().status).toBe('ready')
    f.setWallNow(expiresAt)
    expect(f.claim().accepted).toBe(false)
    expect(f.order()).toMatchObject({
        status: 'cancelled',
        depositRefunded: true,
    })
    expect(f.wallet.gold).toBe(20)
    expect(f.stock('bread')).toBe(0)
    expect(f.warehouse.some(({ itemId }) => itemId === 'spoiled_food')).toBe(
        false
    )
    f.economy.updateFoodSpoilage()
    expect(f.wallet.gold).toBe(20)
})

it('removes expired bakery stock before validating a purchase or ingredient cost', () => {
    const f = fixture()
    expect(f.start()).toBe(true)
    f.tick()
    const loaf = required(f.warehouse.find(({ itemId }) => itemId === 'bread'))
    f.setWallNow(required(loaf.expiresAt) - 1)
    expect(f.stock('bread')).toBe(1)
    f.setWallNow(required(loaf.expiresAt))
    expect(f.trade(f.baker.id).accepted).toBe(false)
    expect(f.trade(f.baker.id, 'spoiled_food', 'sell').accepted).toBe(false)
    expect(f.wallet.gold).toBe(20)
    expect(
        f.warehouse.find(({ instanceId }) => instanceId === loaf.instanceId)
    ).toBeUndefined()
    expect(f.place('rusks').accepted).toBe(true)
    expect(f.order().status).toBe('waiting_materials')
    expect(f.start()).toBe(true)
    f.tick()
    expect(f.start()).toBe(true)
    f.tick()
    expect(f.order().status).toBe('ready')
    expect(f.claim().accepted).toBe(true)
    expect(countInventoryItem(f.buyer.inventory, 'rusks')).toBe(1)
})

it('rejects orders for unknown recipes and refunds automatically on permanent retirement', () => {
    const f = fixture()
    f.baker.progression.constellations.opened.delete(COOKING_STARS.applePie)
    expect(f.place('apple_pie').accepted).toBe(false)
    expect(f.wallet.gold).toBe(20)
    expect(f.place().accepted).toBe(true)
    expect(f.start()).toBe(true)
    const retire = () =>
        f.service.observe(
            [{ kind: 'permadeath', actorId: f.baker.id }],
            (id) => (id === f.baker.id ? f.baker : undefined)
        )
    f.baker.tags.add('state.retired')
    f.baker.alive = false
    retire()
    retire()
    expect(f.order()).toMatchObject({
        status: 'cancelled',
        depositRefunded: true,
    })
    expect(f.wallet.gold).toBe(20)
    f.tick()
    expect(f.stock('bread')).toBe(1)
    expect(f.claim().accepted).toBe(false)
    expect(f.wallet.gold).toBe(20)
})
