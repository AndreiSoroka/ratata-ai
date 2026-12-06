import {
    CENTER_LOCATION_ID,
    isEdibleItem,
    type MarketItemId,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import { CityEconomyService } from '../src/game/cityEconomy'
import {
    CITY_FOOD_CONSUMPTION_PER_10_MINUTES,
    periodMs,
} from '../src/game/cityEconomyStock'
import { addInventoryItems, createItemInstance } from '../src/game/inventory'
import { QuestFunding } from '../src/game/questFunding'
import { required } from './containerTestHelpers'

function row(economy: CityEconomyService, itemId: MarketItemId, now = 0) {
    return required(
        economy
            .snapshot(CENTER_LOCATION_ID, now)
            ?.rows.find((entry) => entry.itemId === itemId)
    )
}

it('keeps internal material deliveries above the paid purchase limit and lets shoppers buy them', () => {
    const economy = new CityEconomyService(0)
    expect(row(economy, 'iron_ore')).toMatchObject({
        stock: 0,
        capacity: 12,
        basePrice: 2,
    })
    const ore = Array.from({ length: 13 }, () => createItemInstance('iron_ore'))
    const delivered = [...ore]
    expect(
        economy.depositWarehouseMaterials(
            CENTER_LOCATION_ID,
            ore,
            'iron_ore',
            5
        )
    ).toBe(true)
    expect(ore).toHaveLength(0)
    const market = row(economy, 'iron_ore')
    expect(market).toMatchObject({
        stock: 13,
        capacity: 12,
        sellPrice: null,
        deliveredLast10Minutes: 13,
    })

    const player = new GameCharacter({
        id: 'warehouse-customer',
        nickname: 'Customer',
        archetype: 'human',
        controllerKind: 'network_player',
        faction: 'peaceful',
        spawnPosition: { x: 24, y: 24 },
    })
    const wallet = createAdventureState()
    wallet.gold = 100
    expect(
        economy.trade(
            player,
            wallet,
            {
                type: 'market_trade',
                side: 'buy',
                npcId: 'market',
                itemId: 'iron_ore',
                quantity: 1,
                expectedTotal: required(market.buyPrice),
                requestId: 'ore-buy',
            },
            6
        ).accepted
    ).toBe(true)
    expect(player.inventory[0]?.instanceId).toBe(delivered[0]?.instanceId)
    expect(row(economy, 'iron_ore')).toMatchObject({
        stock: 12,
        sellPrice: null,
    })
})

it('consumes real warehouse fuel and ore atomically above the city reserves', () => {
    const economy = new CityEconomyService(0)
    const cityId = CENTER_LOCATION_ID
    const cargo: Array<ReturnType<typeof createItemInstance>> = []
    for (const [itemId, quantity] of [
        ['wood', 17 - row(economy, 'wood').stock],
        ['brushwood', 7],
        ['iron_ore', 1],
    ] as const) {
        expect(
            addInventoryItems(cargo, [createItemInstance(itemId, quantity)])
        ).toBe(true)
        expect(
            economy.depositWarehouseMaterials(cityId, cargo, itemId, 0)
        ).toBe(true)
    }
    const costs = { wood: 5, brushwood: 1, iron_ore: 1 }
    expect(
        economy.consumeWarehouseMaterials(cityId, costs, 1, {
            wood: 13,
            brushwood: 12,
        })
    ).toBe(false)
    expect(row(economy, 'iron_ore').stock).toBe(1)
    expect(row(economy, 'wood').stock).toBe(17)
    expect(
        economy.consumeWarehouseMaterials(cityId, costs, 2, {
            wood: 12,
            brushwood: 12,
        })
    ).toBe(true)
    expect(row(economy, 'iron_ore')).toMatchObject({
        stock: 0,
        consumedLast10Minutes: 1,
    })
    expect(row(economy, 'wood')).toMatchObject({
        stock: 12,
        consumedLast10Minutes: 5,
    })
    expect(row(economy, 'brushwood')).toMatchObject({
        stock: 12,
        consumedLast10Minutes: 1,
    })
})

it('uses a single FEFO food queue and tracks warehouse spoilage separately from eaten portions', () => {
    let wallNow = 10_000
    const cities = [CENTER_LOCATION_ID]
    const economy = new CityEconomyService(
        0,
        cities,
        new QuestFunding(cities),
        () => wallNow
    )
    const warehouse = required(economy.questInventory(CENTER_LOCATION_ID))
    const apples = warehouse.filter(({ itemId }) => itemId === 'food')
    expect(apples).toHaveLength(12)
    for (const apple of apples) {
        expect(apple.expiresAt).toBe(wallNow + 2 * 60 * 60_000)
    }
    warehouse.splice(
        0,
        warehouse.length,
        ...warehouse.filter(({ itemId }) => !isEdibleItem(itemId))
    )
    const supply = [
        { ...createItemInstance('food'), expiresAt: wallNow + 500 },
        { ...createItemInstance('bread'), expiresAt: wallNow + 200 },
        { ...createItemInstance('rusks'), expiresAt: wallNow + 400 },
        { ...createItemInstance('apple_pie'), expiresAt: wallNow + 100 },
    ]
    for (const item of supply) {
        if (!isEdibleItem(item.itemId)) {
            throw new Error('Expected edible test supply')
        }
        expect(
            economy.depositWarehouseMaterials(
                CENTER_LOCATION_ID,
                [item],
                item.itemId,
                0
            )
        ).toBe(true)
    }
    const interval = periodMs / CITY_FOOD_CONSUMPTION_PER_10_MINUTES
    wallNow += 100
    economy.update(interval)
    expect(row(economy, 'apple_pie', interval)).toMatchObject({
        stock: 0,
        spoiledLast10Minutes: 1,
        consumedLast10Minutes: 0,
    })
    expect(row(economy, 'bread', interval)).toMatchObject({
        stock: 0,
        consumedLast10Minutes: 1,
        spoiledLast10Minutes: 0,
    })
    expect(row(economy, 'food').stock).toBe(1)
    expect(row(economy, 'rusks').stock).toBe(1)
    expect(warehouse.some(({ itemId }) => itemId === 'spoiled_food')).toBe(
        false
    )
    economy.update(2 * interval)
    expect(row(economy, 'rusks', 2 * interval).consumedLast10Minutes).toBe(1)
    expect(row(economy, 'food').stock).toBe(1)
    wallNow += periodMs
    expect(row(economy, 'apple_pie', 2 * interval).spoiledLast10Minutes).toBe(0)
})
