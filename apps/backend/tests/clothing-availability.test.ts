import {
    CENTER_LOCATION_ID,
    type MarketClientMessage,
    type MarketItemId,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import { parseClientMessage } from '../src/game/messages'
import { createLocationState } from '../src/game/worldLocationState'
import { chestHero, chestId, chestNavigation, now } from './chestTestHelpers'

it('sells all clothing at Savva’s market and restocks the new pieces on server time', () => {
    const service = new AdventureService({
        now: () => 0,
        resourceNodes: [],
        worldObjects: [],
    })
    const actor = chestHero('shopper')
    const merchant = new GameCharacter({
        id: 'npc_merchant_1',
        nickname: 'Савва',
        archetype: 'human',
        controllerKind: 'scripted',
        faction: 'peaceful',
        spawnPosition: actor.position,
    })
    const navigation = chestNavigation('test')
    const clothing = [
        ['boots', 18],
        ['warrior_boots', 24],
        ['traveler_boots', 20],
        ['padded_armor', 24],
        ['chainmail', 36],
        ['scout_jacket', 22],
    ] as const
    const stock = (itemId: MarketItemId) =>
        service.economy
            .snapshot(CENTER_LOCATION_ID, 0)
            ?.rows.find((entry) => entry.itemId === itemId)?.stock
    service.grantGoldOnce(actor.id, 150, 'seed')
    expect(
        service.handleResult(
            actor,
            { type: 'interact', targetId: merchant.id },
            [merchant],
            navigation,
            0
        ).accepted
    ).toBe(true)

    for (const [itemId, price] of clothing) {
        const offer = service
            .snapshot(actor.id, actor.locationId, actor)
            .market?.rows.find((entry) => entry.itemId === itemId)
        expect(offer).toMatchObject({ buyPrice: price, stock: 3 })
        const buy: MarketClientMessage = {
            type: 'market_trade',
            npcId: merchant.id,
            side: 'buy',
            itemId,
            quantity: 1,
            expectedTotal: price,
            requestId: `buy-${itemId}`,
        }
        expect(parseClientMessage(JSON.stringify(buy)).message).toEqual(buy)
        expect(
            service.handleResult(actor, buy, [merchant], navigation, 0).accepted
        ).toBe(true)
        expect(stock(itemId)).toBe(2)
    }
    expect(actor.inventory.map((item) => item.itemId)).toEqual(
        clothing.map(([itemId]) => itemId)
    )
    expect(service.snapshot(actor.id).gold).toBe(6)

    service.economy.update(599_999)
    expect(stock('warrior_boots')).toBe(2)
    service.economy.update(600_000)
    service.economy.update(600_000)
    expect(stock('boots')).toBe(2)
    for (const [itemId] of clothing.slice(1)) {
        expect(stock(itemId)).toBe(3)
    }
    service.economy.update(6_000_000)
    for (const [itemId] of clothing.slice(1)) {
        expect(stock(itemId)).toBe(6)
    }
})

it('shares the once-rolled loot of an authored dungeon location', () => {
    const locationId = 'underground-test'
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.25)
    const { inventory } = createLocationState(
        {
            id: locationId,
            biome: 'dungeon',
            name: 'Подземелье',
            row: 0,
            column: 0,
            dangerLevel: 1,
        },
        chestNavigation('test'),
        undefined,
        undefined
    )
    random.mockReturnValue(0.99)
    const actor = chestHero('dungeon-explorer')
    const neighbor = chestHero('dungeon-neighbor', actor.position)
    actor.locationId = locationId
    neighbor.locationId = locationId
    inventory.openChestById(actor, chestId, now)
    const items = inventory.containers.snapshot(actor, now)?.items
    expect(items).toMatchObject([
        { itemId: 'simple_bow' },
        { itemId: 'wooden_arrow', quantity: 10 },
        { itemId: 'food' },
        { itemId: 'scout_jacket' },
    ])
    inventory.openChestById(neighbor, chestId, now)
    expect(inventory.containers.snapshot(neighbor, now)?.items).toEqual(items)
    inventory.containers.handle(
        actor,
        { type: 'take_all_chest_items', chestId },
        now
    )
    expect(actor.inventory).toEqual(items)
    inventory.openChestById(neighbor, chestId, now)
    expect(inventory.containers.snapshot(neighbor, now)?.items).toEqual([])
})
