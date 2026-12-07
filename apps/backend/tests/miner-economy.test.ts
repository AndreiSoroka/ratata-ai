import {
    type AdventureClientMessage,
    ARTISAN_MINING_RULES,
    CENTER_LOCATION_ID,
    type MarketItemId,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { repairSnapshot } from '../src/game/adventureTrading'
import type { GameCharacter } from '../src/game/character'
import { CompanionService } from '../src/game/companions'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { resolveMapRoot } from '../src/game/navigation'
import type { GameRoom } from '../src/game/room'
import {
    characterMovementIntent,
    travelRoomCharacter,
} from '../src/game/roomTravel'
import { createSupportNpcs } from '../src/game/supportNpcs'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { createEconomyWorkers } from '../src/game/workerSpawns'
import { roomTickMs } from '../src/game/worldClock'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'
import { required } from './containerTestHelpers'
import { economyWorkerFixture, source } from './workerEconomyFixture'

it('delivers a whole authored vein above the market limit', () => {
    const rock = source('stone')
    const scrap = {
        ...source('branches', { x: 96, y: 72 }, 'scrap'),
        kind: 'scrap' as const,
    }
    const test = economyWorkerFixture([scrap, rock], { job: 'miner' })
    test.stockTo('stone', 9)
    test.run(24_000)
    expect(test.remaining(rock.id)).toBeLessThan(rock.remaining)
    expect(test.remaining(rock.id)).toBeGreaterThan(0)
    expect(test.deliveries).not.toHaveBeenCalled()
    test.run(200_000)
    expect(test.remaining(rock.id)).toBe(0)
    expect(test.remaining(scrap.id)).toBe(scrap.remaining)
    expect(test.row('stone')).toMatchObject({ capacity: 12, stock: 17 })
    expect(countInventoryItem(test.worker.inventory, 'stone')).toBe(0)
    expect(test.worker.equipment.weapon?.durability).toBe(
        1_000 - rock.remaining * ARTISAN_MINING_RULES.baseStrikes
    )
    expect(
        test.commands.filter((message) => message.type === 'market_trade')
    ).toEqual([])
    expect(test.service.snapshot(test.worker.id).gold).toBe(20)
    expect(readWorkerActivity(test.worker)?.text).toContain('на площади')

    test.advanceTo(600_000)
    test.run(20_000)
    expect(test.row('stone').stock).toBe(16)
    expect(countInventoryItem(test.worker.inventory, 'stone')).toBe(0)
    expect(readWorkerActivity(test.worker)?.text).toContain('на площади')
})

it('restores the issued pickaxe and boots at the smith without spending gold', () => {
    const test = economyWorkerFixture([source('stone')], { job: 'miner' })
    const pickaxe = required(test.worker.equipment.weapon)
    const boots = required(test.worker.equipment.boots)
    pickaxe.durability = 0
    boots.durability = 0
    const quote = repairSnapshot(test.worker)
    expect(quote.total).toBe(0)
    expect(
        quote.items.map(({ instanceId, price }) => [instanceId, price])
    ).toEqual([
        [pickaxe.instanceId, 0],
        [boots.instanceId, 0],
    ])
    test.run(1_500)
    expect(pickaxe.durability).toBeGreaterThan(0)
    expect(boots.durability).toBeGreaterThan(0)
    expect(test.service.snapshot(test.worker.id).gold).toBe(20)
    expect(test.commands).toContainEqual(
        expect.objectContaining({ type: 'repair_items', expectedTotal: 0 })
    )
})

it('collects only its own loose ore and delivers it with the mined stone', () => {
    const stone = { ...source('stone'), remaining: 1 }
    const test = economyWorkerFixture([stone], {
        job: 'miner',
        harvestRandom: () => 0,
    })
    const unrelated = createItemInstance('iron_ore')
    test.inventory.dropItemNear(unrelated, { x: 160, y: 72 }, 'someone-else')
    test.run(20_000)

    expect(test.row('stone').stock).toBe(4)
    expect(test.row('iron_ore').stock).toBe(1)
    expect(countInventoryItem(test.worker.inventory, 'iron_ore')).toBe(0)
    expect(test.inventory.snapshotItems()).toEqual([
        expect.objectContaining({ itemId: 'iron_ore' }),
    ])
})

it('mines a vein for actual ore when there is none in the city reserve', () => {
    const ore = {
        ...source('stone', { x: 200, y: 72 }, 'iron-vein'),
        kind: 'iron_ore' as const,
    }
    const test = economyWorkerFixture([ore], {
        job: 'miner',
        harvestRandom: () => 0,
    })
    test.stockTo('stone', 10)
    test.run(200_000)

    expect(test.commands.filter(({ type }) => type === 'gather')).toHaveLength(
        ore.remaining * ARTISAN_MINING_RULES.baseStrikes
    )
    expect(test.remaining(ore.id)).toBe(0)
    expect(test.row('iron_ore')).toMatchObject({
        stock: 8,
        deliveredLast10Minutes: 8,
    })
    expect(countInventoryItem(test.worker.inventory, 'iron_ore')).toBe(0)
    expect(readWorkerActivity(test.worker)?.reason).toBe('stock_sufficient')
})

// Three simulated hours run every movement tick against the authored region.
it('supplies three hours of city stone consumption with ordinary movement ticks', () => {
    const fixture = regionalMinerFixture()
    const tenMinutes = 10 * 60_000
    fixture.advanceTo(400_000)
    expect(fixture.stock()).toMatchObject({
        stock: 11,
        deliveredLast10Minutes: 8,
    })
    let delivered = 0
    for (let interval = 1; interval <= 18; interval += 1) {
        fixture.advanceTo(interval * tenMinutes + 400_000)
        const stock = fixture.stock()
        expect(stock.stock).toBeGreaterThanOrEqual(9)
        expect(stock.consumedLast10Minutes).toBe(1)
        delivered += stock.deliveredLast10Minutes
    }
    expect(fixture.stock().stock).toBe(11 + delivered - 18)
    expect(fixture.marketTrades).toBe(0)
    expect(fixture.service.snapshot(fixture.worker.id).gold).toBe(20)
}, 180_000)

it('takes an ordinary regional round trip to an authored quarry when the city veins are unavailable', () => {
    const fixture = regionalMinerFixture({ cityVeinsAvailable: false })
    fixture.advanceTo(400_000)
    expect(fixture.stock()).toMatchObject({
        stock: 11,
        deliveredLast10Minutes: 8,
    })
    const [home, outbound, quarry, inbound, returned] = fixture.visited
    expect(home).toBe(CENTER_LOCATION_ID)
    expect(outbound).toBeDefined()
    expect(quarry).toBeDefined()
    expect(new Set([home, outbound, quarry]).size).toBe(3)
    expect(inbound).toBeDefined()
    expect(inbound).not.toBe(quarry)
    expect(returned).toBe(CENTER_LOCATION_ID)
}, 15_000)

it('walks across two region boundaries to the generated mine and delivers ore to town', () => {
    const fixture = regionalMinerFixture({ oreTrip: true })
    fixture.advanceTo(400_000)

    expect(fixture.stock('iron_ore')).toMatchObject({
        stock: 8,
        deliveredLast10Minutes: 8,
    })
    const [home, outbound, mine, inbound, returned] = fixture.visited
    expect(home).toBe(CENTER_LOCATION_ID)
    expect(new Set([home, outbound, mine]).size).toBe(3)
    expect(inbound).toBe(outbound)
    expect(returned).toBe(home)
    expect(
        fixture.service
            .resourceSnapshot(required(mine))
            .find(({ kind }) => kind === 'iron_ore')?.phase
    ).toBe('depleted')
}, 15_000)

function regionalMinerFixture({
    cityVeinsAvailable = true,
    oreTrip = false,
} = {}) {
    let now = 0
    const { city, world, service } = regionalMinerWorld(
        () => now,
        cityVeinsAvailable,
        oreTrip
    )
    const { character: worker, controller } = required(
        createEconomyWorkers(city).find(
            ({ character }) => character.id === 'npc_miner_1'
        )
    )
    const characters = new Map(
        [
            worker,
            ...createSupportNpcs(city, new CompanionService()).map(
                ({ character }) => character
            ),
        ].map((actor) => [actor.id, actor])
    )
    const navigationFor = (actor: GameCharacter) =>
        world.get(actor.locationId).navigation
    const visited = [worker.locationId]
    let marketTrades = 0
    const room = {
        adventureForWorkers: () => service,
        navigationFor,
        charactersFor: (actor: GameCharacter) =>
            [...characters.values()].filter(
                (other) => other.locationId === actor.locationId
            ),
        getCharacter: (id: string) => characters.get(id),
        findVisibleTarget: () => undefined,
        scenarioEnvironment: () => ({ items: [] }),
        requestAdventure: (
            actor: GameCharacter,
            message: AdventureClientMessage
        ) => {
            if (message.type === 'market_trade') {
                marketTrades += 1
            }
            return service.handleResult(
                actor,
                message,
                [...characters.values()],
                navigationFor(actor),
                now
            )
        },
        publishEvents: () => undefined,
        nextLocationToward: world.nextLocationToward,
    } as unknown as GameRoom
    return {
        service,
        worker,
        visited,
        get marketTrades() {
            return marketTrades
        },
        stock: (itemId: MarketItemId = 'stone') =>
            required(
                service.economy
                    .snapshot(CENTER_LOCATION_ID, now)
                    ?.rows.find((row) => row.itemId === itemId)
            ),
        advanceTo: (end: number) => {
            while (now < end) {
                const deltaMs = Math.min(roomTickMs, end - now)
                now += deltaMs
                service.update(
                    now,
                    (id) => world.get(id).navigation,
                    characters.values()
                )
                controller.update(worker, room, now)
                const intent = characterMovementIntent(worker, now, deltaMs)
                const before = { ...worker.position }
                advanceCharacter({
                    character: worker,
                    navigation: navigationFor(worker),
                    deltaMs,
                    now,
                })
                travelRoomCharacter(
                    worker,
                    intent,
                    world,
                    characters,
                    now,
                    before
                )
                if (visited.at(-1) !== worker.locationId) {
                    visited.push(worker.locationId)
                }
            }
        },
    }
}

function regionalMinerWorld(
    now: () => number,
    cityVeinsAvailable: boolean,
    oreTrip: boolean
) {
    const maps = new WorldMaps({
        seed: 'artisan-economy-verification',
        epoch: 'miner-economy-test',
        ...(oreTrip ? {} : { mapRoot: resolveMapRoot() }),
    })
    const city = maps.navigation(CENTER_LOCATION_ID)
    const world = new WorldLocations(city, undefined, maps)
    const { resourceNodes: rawNodes, worldObjects } = maps.adventureData()
    const resourceNodes = required(rawNodes)
    const service = new AdventureService({
        now,
        resourceNodes: cityVeinsAvailable
            ? resourceNodes
            : resourceNodes.filter(
                  (node) =>
                      node.locationId !== CENTER_LOCATION_ID ||
                      node.source !== 'stone'
              ),
        worldObjects: required(worldObjects),
        ...(oreTrip
            ? { harvestDrops: { random: () => 0, drop: () => undefined } }
            : {}),
    })
    if (oreTrip) {
        const reserve = Array.from({ length: 7 }, () =>
            createItemInstance('stone')
        )
        expect(
            service.economy.depositWarehouseMaterials(
                CENTER_LOCATION_ID,
                reserve,
                'stone',
                now()
            )
        ).toBe(true)
    }
    return { city, world, service }
}
