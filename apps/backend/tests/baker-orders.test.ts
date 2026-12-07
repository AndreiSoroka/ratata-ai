import {
    type AdventureClientMessage,
    BAKED_ITEM_DEFINITIONS,
    BAKER_NPC_ID,
    type BakeryMarketItemId,
    CENTER_LOCATION_ID,
    COOKING_BASE_DURATION_MS,
    COOKING_STARS,
    DEBUG_MERCHANT_ID,
    FURNACE_DURATION_MS,
    FURNACE_FUEL_OPTIONS,
    type ItemId,
    type MarketCatalogItemId,
    OVEN_FUEL_WOOD,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { CITY_BREAD_PORTIONS_PER_BAKE } from '../src/game/bakeryProduction'
import { GameCharacter } from '../src/game/character'
import { BAKERY_COMMODITIES } from '../src/game/cityEconomyStock'
import {
    addInventoryItems,
    consumeInventoryItems,
    countInventoryItem,
    createItemInstance,
    type InventoryItemInstance,
} from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { initializeNpcProgression } from '../src/game/npcProgression'
import { WAREHOUSE_FUEL_RESERVE } from '../src/game/warehouseFuelReserve'
import type { WorldObjectDefinition } from '../src/game/worldObjectData'
import { required } from './craft-order-fixture'

const ovenId = `${CENTER_LOCATION_ID}:oven:bakery`
const furnaceSite: WorldObjectDefinition = {
    id: `${CENTER_LOCATION_ID}:furnace:smithy`,
    kind: 'furnace',
    name: 'Furnace',
    text: '',
    locationId: CENTER_LOCATION_ID,
    bounds: { x: 48, y: 32, width: 16, height: 16 },
}
const startingGold = 100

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
        worldObjects: [site, furnaceSite],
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
    wallet.gold = startingGold
    const row = (itemId: ItemId) =>
        required(
            economy
                .snapshot(CENTER_LOCATION_ID, gameNow)
                ?.rows.find((entry) => entry.itemId === itemId)
        )
    const stock = (itemId: ItemId) => row(itemId).stock
    seedWarehouse(warehouse)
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
            expectedTotal: required(
                quoteMarketTrade({ ...row(itemId), stock: 1 }, 'buy', 1)
            ),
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
        quantity = 1
    ) =>
        act({
            type: 'market_trade',
            npcId,
            itemId,
            side,
            quantity,
            expectedTotal:
                itemId === 'spoiled_food'
                    ? 0
                    : (quoteMarketTrade(row(itemId), side, quantity) ?? 0),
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
        row,
        stock,
        order,
        tick,
        start,
        startSmith: (smith: GameCharacter) =>
            service.furnace.startSmith(smith, furnaceSite, navigation, gameNow),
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

function make(id: string, scripted: boolean): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: scripted ? 'scripted' : 'network_player',
        faction: 'peaceful',
        spawnPosition: { x: 24, y: 40 },
    })
}

function seedWarehouse(warehouse: InventoryItemInstance[]): void {
    warehouse.splice(
        0,
        warehouse.length,
        ...warehouse.filter(
            ({ itemId }) => itemId !== 'wood' && itemId !== 'grain'
        )
    )
    expect(
        addInventoryItems(
            warehouse,
            [
                createItemInstance('grain', 18),
                createItemInstance('wood', WAREHOUSE_FUEL_RESERVE.wood + 12),
            ],
            Infinity
        )
    ).toBe(true)
}

it('bakes finite fresh stock from warehouse grain and sells only through Elisey', () => {
    const f = fixture(() => 0.89)
    expect(f.stock('bread')).toBe(0)
    const grain = f.stock('grain')
    const wood = f.stock('wood')
    expect(f.start()).toBe(true)
    expect(f.start()).toBe(false)
    const batch = f.service.oven.snapshot(ovenId, undefined, f.gameNow())
    expect(batch.status).toBe('working')
    if (batch.status !== 'working') {
        throw new Error('Expected a working stock batch')
    }
    expect(f.stock('grain')).toBe(grain - 3 * batch.quantity)
    expect(f.stock('wood')).toBe(wood - OVEN_FUEL_WOOD)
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
    const buyPrice = required(f.row('bread').buyPrice)
    expect(buyPrice).toBeGreaterThan(BAKERY_COMMODITIES.bread.basePrice)
    expect(f.trade(f.baker.id).accepted).toBe(true)
    expect(f.buyer.inventory).toContainEqual(loaf)
    expect(f.wallet.gold).toBe(startingGold - buyPrice)
    expect(f.stock('bread')).toBe(batch.quantity - 1)
    const salePrice = required(f.row('bread').sellPrice)
    expect(f.trade(f.baker.id, 'bread', 'sell').accepted).toBe(true)
    expect(f.wallet.gold).toBe(startingGold - buyPrice + salePrice)
    f.warehouse.splice(0, f.warehouse.length)
    expect(f.start()).toBe(false)
})

it('dries only surplus bread and never spends the smith and baker fuel reserve', () => {
    const f = fixture()
    const freshBread = createItemInstance(
        'bread',
        BAKERY_COMMODITIES.bread.target + 2,
        f.wallNow()
    )
    f.warehouse.splice(0, f.warehouse.length)
    expect(
        addInventoryItems(
            f.warehouse,
            [
                freshBread,
                createItemInstance(
                    'wood',
                    WAREHOUSE_FUEL_RESERVE.wood + OVEN_FUEL_WOOD - 1
                ),
            ],
            Infinity
        )
    ).toBe(true)
    expect(f.start()).toBe(false)
    expect(f.stock('bread')).toBe(BAKERY_COMMODITIES.bread.target + 2)
    expect(
        addInventoryItems(f.warehouse, [createItemInstance('wood')], Infinity)
    ).toBe(true)
    expect(f.start()).toBe(true)
    expect(f.stock('wood')).toBe(WAREHOUSE_FUEL_RESERVE.wood)
    expect(f.stock('bread')).toBe(BAKERY_COMMODITIES.bread.target)
    f.tick()
    expect(f.stock('rusks')).toBe(2)
    expect(f.start()).toBe(false)
})

it('shares finite warehouse fuel and delivers the city iron after Ignat leaves', () => {
    const f = fixture()
    const smith = make('npc_smith_1', true)
    const fuel = FURNACE_FUEL_OPTIONS.wood
    const { wood, brushwood } = WAREHOUSE_FUEL_RESERVE
    const iron = f.stock('scrap')
    expect(
        consumeInventoryItems(f.warehouse, {
            wood: f.stock('wood') - wood - fuel.wood,
        })
    ).toBe(true)
    expect(
        addInventoryItems(
            f.warehouse,
            [
                createItemInstance('iron_ore'),
                createItemInstance('brushwood', fuel.brushwood),
            ],
            Infinity
        )
    ).toBe(true)

    expect(f.start()).toBe(true)
    expect(f.startSmith(smith)).toBe(false)
    expect(f.stock('iron_ore')).toBe(1)
    expect(f.stock('wood')).toBe(wood + fuel.wood - OVEN_FUEL_WOOD)
    expect(f.stock('brushwood')).toBe(brushwood + fuel.brushwood)
    expect(
        addInventoryItems(
            f.warehouse,
            [createItemInstance('wood', OVEN_FUEL_WOOD)],
            Infinity
        )
    ).toBe(true)
    expect(f.startSmith(smith)).toBe(true)

    smith.position = { x: 120, y: 58 }
    f.tick(FURNACE_DURATION_MS - 1)
    expect(f.service.furnace.attendingAsSmith(smith)).toBe(false)
    expect(f.stock('scrap')).toBe(iron)
    expect(f.stock('iron_ore')).toBe(0)
    expect(f.stock('wood')).toBe(wood)
    expect(f.stock('brushwood')).toBe(brushwood)

    f.tick(FURNACE_DURATION_MS)
    f.tick(COOKING_BASE_DURATION_MS)
    expect(f.service.furnace.snapshot(furnaceSite.id)).toEqual({
        status: 'idle',
    })
    expect(f.stock('scrap')).toBe(iron + 1)
    expect(f.stock('bread')).toBe(CITY_BREAD_PORTIONS_PER_BAKE)
    expect(countInventoryItem(smith.inventory, 'scrap')).toBe(0)
})

it('buys only food with at least half its actual shelf life and sells newest stock first', () => {
    const f = fixture()
    const now = f.wallNow()
    const halfLife = BAKED_ITEM_DEFINITIONS.bread.shelfLifeMs / 2
    const dried = createItemInstance('bread', 1, now - 2 * halfLife - 1, 2)
    const halfFresh = createItemInstance('bread', 1, now - halfLife)
    const justBaked = createItemInstance('bread', 1, now)
    f.buyer.inventory.push(dried, halfFresh, justBaked)
    expect(f.trade(f.baker.id, 'bread', 'sell', 3).accepted).toBe(false)
    expect(f.buyer.inventory).toEqual([dried, halfFresh, justBaked])
    expect(f.wallet.gold).toBe(startingGold)
    expect(f.trade(f.baker.id, 'bread', 'sell', 2).accepted).toBe(true)
    expect(f.buyer.inventory).toEqual([dried])
    expect(f.trade(f.baker.id).accepted).toBe(true)
    expect(f.buyer.inventory).toContainEqual(justBaked)
    expect(f.warehouse).toContainEqual(halfFresh)
    expect(f.warehouse).not.toContainEqual(dried)
})

it('trades every baked food at the bakery and apples at the regular merchant', () => {
    const f = fixture()
    for (const itemId of [
        'apple_pie',
        'bitter_bun',
        'charm_bun',
        'road_flatbread',
        'rusks',
    ] as const) {
        f.buyer.inventory.push(createItemInstance(itemId, 1, f.wallNow()))
        expect(f.trade(f.merchant.id, itemId, 'sell').accepted).toBe(false)
        expect(f.trade(f.baker.id, itemId, 'sell').accepted).toBe(true)
        expect(f.trade(f.baker.id, itemId, 'buy').accepted).toBe(true)
    }
    const apple = createItemInstance('food', 1, f.wallNow())
    f.buyer.inventory.push(apple)
    expect(f.trade(f.baker.id, 'food', 'sell').accepted).toBe(false)
    expect(f.trade(f.merchant.id, 'food', 'sell').accepted).toBe(true)
})

it('keeps a paid batch reserved through recoverable death and departure and claims one real loaf', () => {
    const f = fixture()
    expect(f.place().accepted).toBe(true)
    const { deposit, fullPrice } = f.order()
    expect(f.wallet.gold).toBe(startingGold - deposit)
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
    expect(f.wallet.gold).toBe(startingGold - fullPrice)
    expect(countInventoryItem(f.buyer.inventory, 'bread')).toBe(1)
})

it('refunds the deposit exactly once at the third burnt paid batch', () => {
    const f = fixture(() => 0.99)
    expect(f.place().accepted).toBe(true)
    const { deposit } = f.order()
    const attempts = new Set<string>()
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        expect(f.start()).toBe(true)
        attempts.add(required(f.order().batchId))
        f.tick()
        expect(f.wallet.gold).toBe(
            attempt === 3 ? startingGold : startingGold - deposit
        )
    }
    expect(attempts.size).toBe(3)
    expect(f.row('grain').consumedLast10Minutes).toBeGreaterThanOrEqual(9)
    expect(f.row('wood').consumedLast10Minutes).toBeGreaterThanOrEqual(6)
    expect(f.order()).toMatchObject({
        status: 'cancelled',
        depositRefunded: true,
    })
    f.tick()
    expect(f.wallet.gold).toBe(startingGold)
    expect(f.order().status).toBe('cancelled')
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
    expect(f.wallet.gold).toBe(startingGold)
    expect(f.stock('bread')).toBe(0)
    expect(f.warehouse.some(({ itemId }) => itemId === 'spoiled_food')).toBe(
        false
    )
    f.economy.updateFoodSpoilage()
    expect(f.wallet.gold).toBe(startingGold)
})

it('removes expired bakery stock before validating a purchase or ingredient cost', () => {
    const f = fixture()
    expect(f.start()).toBe(true)
    f.tick()
    const loaf = required(f.warehouse.find(({ itemId }) => itemId === 'bread'))
    const loaves = f.stock('bread')
    f.setWallNow(required(loaf.expiresAt) - 1)
    expect(f.stock('bread')).toBe(loaves)
    f.setWallNow(required(loaf.expiresAt))
    expect(f.trade(f.baker.id).accepted).toBe(false)
    expect(f.trade(f.baker.id, 'spoiled_food', 'sell').accepted).toBe(false)
    expect(f.wallet.gold).toBe(startingGold)
    expect(f.row('bread').spoiledLast10Minutes).toBe(loaves)
    expect(
        f.warehouse.find(({ instanceId }) => instanceId === loaf.instanceId)
    ).toBeUndefined()
    expect(f.place('rusks').accepted).toBe(true)
    expect(f.order().status).toBe('waiting_materials')
    f.buyer.inventory.push(createItemInstance('bread', 1, f.wallNow()))
    expect(f.trade(f.baker.id, 'bread', 'sell').accepted).toBe(true)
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
    expect(f.wallet.gold).toBe(startingGold)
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
    expect(f.wallet.gold).toBe(startingGold)
    f.tick()
    expect(f.stock('bread')).toBe(1)
    expect(f.claim().accepted).toBe(false)
    expect(f.wallet.gold).toBe(startingGold)
})
