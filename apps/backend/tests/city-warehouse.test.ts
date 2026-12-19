import {
    CENTER_LOCATION_ID,
    isEdibleItem,
    type MarketItemId,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import { CityEconomyService } from '../src/game/cityEconomy'
import { periodMs } from '../src/game/cityEconomyStock'
import { addInventoryItems, createItemInstance } from '../src/game/inventory'
import { QuestFunding } from '../src/game/questFunding'
import { RewardReservations } from '../src/game/rewardReservations'
import { required } from './containerTestHelpers'

const pointMs = SATIETY_DURATION_MS / MAX_SATIETY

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
    const openingWood = row(economy, 'wood').stock
    const wood = openingWood + 3
    const cargo: Array<ReturnType<typeof createItemInstance>> = []
    for (const [itemId, quantity] of [
        ['wood', 3],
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
            wood: wood - 4,
            brushwood: 12,
        })
    ).toBe(false)
    expect(row(economy, 'iron_ore').stock).toBe(1)
    expect(row(economy, 'wood').stock).toBe(wood)
    expect(
        economy.consumeWarehouseMaterials(cityId, costs, 2, {
            wood: wood - 5,
            brushwood: 12,
        })
    ).toBe(true)
    expect(row(economy, 'iron_ore')).toMatchObject({
        stock: 0,
        consumedLast10Minutes: 1,
    })
    expect(row(economy, 'wood')).toMatchObject({
        stock: wood - 5,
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
    expect(apples.map((item) => item.quantity)).toEqual([5, 5, 2])
    for (const apple of apples) {
        expect(apple.expiresAt).toBe(wallNow + 2 * 60 * 60_000)
    }
    warehouse.splice(
        0,
        warehouse.length,
        ...warehouse.filter(({ itemId }) => !isEdibleItem(itemId))
    )
    const reward = {
        ...createItemInstance('bitter_bun'),
        expiresAt: wallNow + 150,
    }
    const supply = [
        { ...createItemInstance('food'), expiresAt: wallNow + 500 },
        { ...createItemInstance('bread'), expiresAt: wallNow + 200 },
        { ...createItemInstance('rusks'), expiresAt: wallNow + 400 },
        { ...createItemInstance('apple_pie'), expiresAt: wallNow + 100 },
        reward,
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
    const reservations = new RewardReservations()
    expect(
        reservations.reserve(
            'quest-reward',
            { inventory: warehouse, wallet: { gold: 0 } },
            0,
            [{ instanceId: reward.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    const resident = hungryResident('resident', 25)
    resident.inventory.push(createItemInstance('food', 1, wallNow))
    wallNow += 100
    economy.update(100)
    economy.feedResidents([resident], 100)
    expect(resident.inventory).toHaveLength(0)
    expect(row(economy, 'bread', 100).stock).toBe(1)
    expect(row(economy, 'apple_pie', 100)).toMatchObject({
        stock: 0,
        spoiledLast10Minutes: 1,
        consumedLast10Minutes: 0,
    })
    resident.satietyReserveMs = 25 * pointMs
    economy.feedResidents([resident], 101)
    expect(row(economy, 'bread', 101)).toMatchObject({
        stock: 0,
        consumedLast10Minutes: 1,
        spoiledLast10Minutes: 0,
    })
    expect(row(economy, 'food').stock).toBe(1)
    expect(row(economy, 'rusks').stock).toBe(1)
    expect(warehouse.some(({ itemId }) => itemId === 'spoiled_food')).toBe(
        false
    )
    resident.satietyReserveMs = 25 * pointMs
    economy.feedResidents([resident], 102)
    expect(row(economy, 'rusks', 102).consumedLast10Minutes).toBe(1)
    expect(row(economy, 'bitter_bun', 102)).toMatchObject({
        stock: 1,
        consumedLast10Minutes: 0,
    })
    expect(row(economy, 'food').stock).toBe(1)
    wallNow += periodMs
    expect(row(economy, 'apple_pie', 102).spoiledLast10Minutes).toBe(0)
})

it('serves real portions in rounds and resumes when the warehouse is resupplied', () => {
    const economy = new CityEconomyService(0)
    const warehouse = required(economy.questInventory(CENTER_LOCATION_ID))
    for (let index = warehouse.length - 1; index >= 0; index--) {
        if (isEdibleItem(warehouse[index]?.itemId)) {
            warehouse.splice(index, 1)
        }
    }
    const first = hungryResident('z', 1)
    const second = hungryResident('a', 4)
    expect(economy.feedResidents([second, first], 1)).toEqual([])
    expect(first.satietyReserveMs).toBe(pointMs)
    expect(row(economy, 'food', 1).consumedLast10Minutes).toBe(0)

    const shipment = Array.from({ length: 3 }, () => createItemInstance('food'))
    expect(
        economy.depositWarehouseMaterials(
            CENTER_LOCATION_ID,
            shipment,
            'food',
            2
        )
    ).toBe(true)
    const events = economy.feedResidents([second, first], 2)
    expect(
        events
            .filter(({ kind }) => kind === 'item_eat')
            .map(({ actorId }) => actorId)
    ).toEqual([first.id, second.id, first.id])
    expect(second.satietyReserveMs).toBe(19 * pointMs)
    expect(row(economy, 'food', 2)).toMatchObject({
        stock: 0,
        deliveredLast10Minutes: 3,
        consumedLast10Minutes: 3,
    })
})

function hungryResident(id: string, satiety: number): GameCharacter {
    const actor = new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: 'scripted',
        faction: 'peaceful',
        locationId: CENTER_LOCATION_ID,
        spawnPosition: { x: 24, y: 24 },
    })
    actor.satietyReserveMs = satiety * pointMs
    return actor
}
