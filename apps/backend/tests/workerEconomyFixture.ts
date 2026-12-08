import {
    type AdventureClientMessage,
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    HERBALIST_MERCHANT_ID,
    type MarketItemId,
    type MarketRow,
    quoteMarketTrade,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { createAdventureState } from '../src/game/adventureState'
import { GameCharacter } from '../src/game/character'
import { EconomyWorkerController } from '../src/game/economyWorkers'
import {
    addInventoryItems,
    createItemInstance,
    equipDirect,
} from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService, type TileCoordinate } from '../src/game/navigation'
import { findVisibleTarget } from '../src/game/queries'
import type { GameRoom } from '../src/game/room'
import { registerFieldWorkerEquipment } from '../src/game/workerEquipment'
import type { FieldSupplierJob } from '../src/game/workerSupplies'
import { WorldInventory } from '../src/game/worldInventory'
import { required } from './containerTestHelpers'

export function economyWorkerFixture(
    resourceNodes: AdventureResourceNode[],
    {
        merchantPresent = true,
        plantable = false,
        job = 'lumberjack',
        harvestRandom,
        walls = [],
    }: {
        merchantPresent?: boolean
        plantable?: boolean
        job?: FieldSupplierJob
        harvestRandom?: () => number
        walls?: readonly TileCoordinate[]
    } = {}
) {
    let now = 0
    const navigation = workerEconomyNavigation(plantable, walls)
    const inventory = new WorldInventory(navigation)
    const service = workerAdventure(
        resourceNodes,
        inventory,
        () => now,
        harvestRandom
    )
    const worker = cityActor(`npc_${job}_1`, { x: 72, y: 72 })
    worker.tags.add(`worker.${job}`)
    worker.tags.add(`worker.city.${CENTER_LOCATION_ID}`)
    equipDirect(
        worker.equipment,
        createItemInstance(job === 'miner' ? 'pickaxe' : 'axe')
    )
    equipDirect(worker.equipment, createItemInstance('boots'))
    registerFieldWorkerEquipment(worker)
    const merchant = cityActor('npc_merchant_1', { x: 24, y: 72 })
    const smith = cityActor('npc_smith_1', { x: 72, y: 24 })
    const herbalist = cityActor(HERBALIST_MERCHANT_ID, { x: 24, y: 136 })
    const controller = new EconomyWorkerController(job)
    const deliveries = vi.spyOn(service, 'deliverWorkerSupplies')
    const characters = merchantPresent
        ? [worker, merchant, smith, herbalist]
        : [worker, smith, herbalist]
    const commands: AdventureClientMessage[] = []
    const room = {
        social: { exchanges: { isBusy: () => false } },
        adventureForWorkers: () => service,
        navigationFor: () => navigation,
        charactersFor: () => characters,
        getCharacter: (id: string) =>
            characters.find((actor) => actor.id === id),
        findVisibleTarget: (actor: GameCharacter, radius: number, at: number) =>
            findVisibleTarget(characters, navigation, actor, radius, at),
        scenarioEnvironment: (actor: GameCharacter, ownDrops = false) => ({
            items: ownDrops
                ? inventory.snapshotHarvestDrops(actor.id)
                : inventory.snapshotItems(),
        }),
        requestPickup: inventory.pickupItem.bind(inventory),
        requestAdventure: (
            actor: GameCharacter,
            message: AdventureClientMessage,
            at: number
        ) => {
            commands.push(message)
            return service.handleResult(
                actor,
                message,
                characters,
                navigation,
                at
            )
        },
        publishEvents: () => undefined,
    } as unknown as GameRoom
    const row = (itemId: MarketItemId) =>
        required(
            service.economy
                .snapshot(CENTER_LOCATION_ID, now)
                ?.rows.find((entry) => entry.itemId === itemId)
        )
    const tick = (at: number) => {
        const deltaMs = Math.min(100, at - now)
        now = at
        service.update(now, () => navigation, characters)
        controller.update(worker, room, now)
        advanceCharacter({ character: worker, deltaMs, now, navigation })
    }
    return {
        worker,
        merchant,
        smith,
        herbalist,
        characters,
        room,
        service,
        deliveries,
        commands,
        inventory,
        navigation,
        row,
        now: () => now,
        remaining: (id: string) =>
            service
                .resourceSnapshot(CENTER_LOCATION_ID)
                .find((node) => node.id === id)?.remaining,
        advanceTo: tick,
        run: (duration: number) => {
            const end = now + duration
            while (now < end) {
                tick(Math.min(now + 100, end))
            }
        },
        stockTo: (itemId: MarketItemId, stock: number) =>
            stockItems(service, merchant, row(itemId), stock, now),
    }
}

export function timberThreshold(
    test: ReturnType<typeof economyWorkerFixture>
): number {
    return Math.ceil(test.row('wood').capacity * 0.8)
}

function workerEconomyNavigation(
    plantable: boolean,
    walls: readonly TileCoordinate[]
): NavigationService {
    const width = 24
    const height = 24
    const solid = Array<boolean>(width * height).fill(false)
    for (const { x, y } of walls) {
        solid[y * width + x] = true
    }
    return new NavigationService({
        id: CENTER_LOCATION_ID,
        width,
        height,
        tileWidth: 16,
        tileHeight: 16,
        solidLayerNames: [],
        solid,
        ...(plantable
            ? { plantable: Array<boolean>(width * height).fill(true) }
            : {}),
        cityAnchors: {
            'service.shop': { x: 56, y: 200 },
            'service.guild': { x: 56, y: 280 },
        },
        cityAreas: { plaza: { x: 24, y: 104, width: 64, height: 32 } },
    })
}

function workerAdventure(
    resourceNodes: AdventureResourceNode[],
    inventory: WorldInventory,
    now: () => number,
    harvestRandom: (() => number) | undefined
): AdventureService {
    return new AdventureService({
        now,
        resourceNodes,
        worldObjects: [],
        ...(harvestRandom === undefined
            ? {}
            : {
                  harvestDrops: {
                      random: harvestRandom,
                      drop: (actor, item) =>
                          inventory.dropItemNear(
                              item,
                              actor.position,
                              actor.id
                          ),
                  },
              }),
    })
}

function stockItems(
    service: AdventureService,
    merchant: GameCharacter,
    row: MarketRow,
    stock: number,
    now: number
): void {
    const quantity = stock - row.stock
    const supplier = cityActor('supplier', merchant.position)
    expect(
        addInventoryItems(supplier.inventory, [
            createItemInstance(row.itemId, quantity),
        ])
    ).toBe(true)
    expect(
        service.economy.trade(
            supplier,
            createAdventureState(),
            {
                type: 'market_trade',
                npcId: merchant.id,
                side: 'sell',
                itemId: row.itemId,
                quantity,
                expectedTotal: quoteMarketTrade(row, 'sell', quantity) ?? 0,
                requestId: 'stock-test',
            },
            now
        ).accepted
    ).toBe(true)
}

export function source(
    kind: 'tree' | 'stone' | 'bush' | 'branches',
    position: Vector2 = { x: 200, y: 72 },
    id: string = kind
): AdventureResourceNode {
    const bounds = {
        x: position.x - 8,
        y: position.y - 16,
        width: 16,
        height: 16,
    }
    const principal = kind === 'tree' || kind === 'stone'
    return {
        id,
        source: kind,
        locationId: CENTER_LOCATION_ID,
        kind:
            kind === 'tree' ? 'wood' : kind === 'stone' ? 'stone' : 'brushwood',
        phase: 'ready',
        remaining: principal ? 8 : kind === 'bush' ? 2 : 1,
        position,
        bounds,
        ...(principal ? { collisionBounds: bounds, matureBounds: bounds } : {}),
    }
}

function cityActor(id: string, spawnPosition: Vector2): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: 'scripted',
        faction: 'peaceful',
        spawnPosition,
    })
}
