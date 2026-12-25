import {
    armoryItemIds,
    CENTER_LOCATION_ID,
    INVENTORY_CAPACITY,
    isArrowItem,
    ITEM_DEFINITIONS,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { craftAdventureRecipe } from '../src/game/adventureCrafting'
import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import { CityEconomyService } from '../src/game/cityEconomy'
import { periodMs } from '../src/game/cityEconomyStock'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { NavigationService } from '../src/game/navigation'
import { generateChestContents } from '../src/game/worldInventoryHelpers'

function hero(id = 'hero') {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: id === 'hero' ? 'network_player' : 'scripted',
        faction: 'peaceful',
        spawnPosition: { x: 24, y: 24 },
    })
}

it('makes a slingshot only when three sticks leave room for the result', () => {
    const actor = hero()
    const state = createAdventureState()
    actor.inventory.push(
        ...Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
            createItemInstance('stone')
        ),
        createItemInstance('brushwood', 4)
    )
    const craft = () => craftAdventureRecipe(actor, state, 'slingshot', 0, 0)
    expect(craft()).toEqual([])
    expect(countInventoryItem(actor.inventory, 'brushwood')).toBe(4)
    actor.inventory.pop()
    actor.inventory.push(createItemInstance('brushwood', 3))
    expect(craft()).toHaveLength(1)
    expect(actor.inventory).toHaveLength(INVENTORY_CAPACITY)
    expect(countInventoryItem(actor.inventory, 'brushwood')).toBe(0)
    expect(actor.inventory.at(-1)).toMatchObject({
        itemId: 'slingshot',
        durability: 40,
    })
    expect(craft()).toEqual([])
})

it.each(['wooden_arrow', 'iron_arrow'] as const)(
    'crafts ten %s and respects stack limits',
    (itemId) => {
        const actor = hero()
        const state = createAdventureState()
        const craft = () => craftAdventureRecipe(actor, state, itemId, 0, 0)
        const command = { type: 'craft', recipeId: itemId }
        expect(parseClientMessage(JSON.stringify(command)).message).toEqual(
            command
        )
        actor.inventory.push(
            createItemInstance('wood'),
            createItemInstance(itemId, 47)
        )
        if (itemId === 'iron_arrow') {
            expect(craft()).toEqual([])
            expect(countInventoryItem(actor.inventory, 'wood')).toBe(1)
            actor.inventory.push(createItemInstance('scrap'))
        }
        expect(craft()).toHaveLength(1)
        expect(actor.inventory).toMatchObject([
            { itemId, quantity: 50 },
            { itemId, quantity: 7 },
        ])
        expect(craft()).toEqual([])
    }
)

it.each([
    ['wooden_arrow', 5],
    ['iron_arrow', 10],
] as const)(
    'sells %s from city stock in whole bundles for %i and replenishes stock',
    (itemId, price) => {
        const economy = new CityEconomyService(0)
        const actor = hero()
        const wallet = createAdventureState()
        wallet.gold = 2 * price
        const row = () =>
            economy
                .snapshot(CENTER_LOCATION_ID, 0)
                ?.rows.find((entry) => entry.itemId === itemId)
        const initial = row()
        if (initial === undefined) {
            throw new Error('Missing arrow market row')
        }
        expect(initial.buyPrice).toBe(price)
        expect(quoteMarketTrade(initial, 'buy', 19)).toBeNull()
        expect(quoteMarketTrade(initial, 'buy', 20)).toBe(2 * price)
        const buy = (quantity: number) =>
            economy.trade(
                actor,
                wallet,
                {
                    type: 'market_trade',
                    npcId: 'merchant',
                    side: 'buy',
                    quantity,
                    expectedTotal: price * 2,
                    requestId: 'test',
                    itemId,
                },
                0
            ).accepted
        expect(buy(19)).toBe(false)
        expect(buy(10)).toBe(false)
        expect(wallet.gold).toBe(2 * price)
        expect(buy(20)).toBe(true)
        expect(countInventoryItem(actor.inventory, itemId)).toBe(20)
        expect(row()?.stock).toBe(initial.stock - 20)
        expect(wallet.gold).toBe(0)
        economy.update(periodMs)
        expect(row()?.stock).toBeGreaterThan(initial.stock - 20)
    }
)

it('preserves a full bag on a failed arrow purchase and issues the bundle once on retry', () => {
    const service = new AdventureService({
        now: () => 0,
        resourceNodes: [],
        worldObjects: [],
    })
    const actor = hero()
    const merchant = hero('npc_merchant_1')
    const navigation = new NavigationService({
        id: 'test',
        solidLayerNames: [],
        width: 20,
        height: 20,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(400).fill(false),
    })
    service.grantGoldOnce(actor.id, 100, 'seed')
    const stock = () =>
        service.economy
            .snapshot(CENTER_LOCATION_ID, 0)
            ?.rows.find((item) => item.itemId === 'wooden_arrow')?.stock ?? 0
    const initial = stock()
    actor.inventory = Array.from({ length: INVENTORY_CAPACITY - 1 }, () =>
        createItemInstance('stone')
    )
    actor.inventory.push(createItemInstance('wooden_arrow', 47))
    const buy = (requestId: string) =>
        service.handleResult(
            actor,
            {
                type: 'market_trade',
                itemId: 'wooden_arrow',
                npcId: merchant.id,
                side: 'buy',
                quantity: 10,
                expectedTotal: 5,
                requestId,
            },
            [merchant],
            navigation,
            0
        )
    expect(buy('full').accepted).toBe(false)
    expect(countInventoryItem(actor.inventory, 'wooden_arrow')).toBe(47)
    expect(service.snapshot(actor.id).gold).toBe(100)
    expect(stock()).toBe(initial)
    actor.inventory.shift()
    expect(buy('retry').accepted).toBe(true)
    expect(buy('retry').events).toEqual([])
    expect(countInventoryItem(actor.inventory, 'wooden_arrow')).toBe(57)
    expect(service.snapshot(actor.id).gold).toBe(95)
    expect(stock()).toBe(initial - 10)
})

it('offers every new model at the market and in ordinary wilderness chests, leaving town and starter loot alone', () => {
    const rows =
        new CityEconomyService(0).snapshot(CENTER_LOCATION_ID, 0)?.rows ?? []
    const pool = ['simple_sword', ...armoryItemIds] as const
    for (const [index, itemId] of pool.entries()) {
        const row = rows.find((item) => item.itemId === itemId)
        expect(row?.buyPrice).toBe(ITEM_DEFINITIONS[itemId].price)
        const random = () => ((index + 0.5) / pool.length) * 0.9
        const contents = generateChestContents(false, random)
        expect(contents[0]?.itemId).toBe(itemId)
        if (isArrowItem(itemId)) {
            expect(contents[0]?.quantity).toBe(10)
        }
        if (itemId.endsWith('_bow')) {
            expect(contents[1]).toMatchObject({
                itemId: 'wooden_arrow',
                quantity: 10,
            })
        }
        expect(
            generateChestContents(
                false,
                random,
                false,
                0,
                CENTER_LOCATION_ID
            )[0]?.itemId
        ).toBe('simple_sword')
        expect(generateChestContents(true, random)).toMatchObject([
            { itemId: 'food' },
        ])
    }
})
