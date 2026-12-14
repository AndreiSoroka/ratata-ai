import {
    type AdventureClientMessage,
    CENTER_LOCATION_ID,
    FARM_PLOTS,
    type GameEventPayload,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'
import { expect } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import type { AdventureActionResult } from '../src/game/adventureTrading'
import { GameCharacter } from '../src/game/character'
import { EconomyWorkerController } from '../src/game/economyWorkers'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService } from '../src/game/navigation'
import type { GameRoom } from '../src/game/room'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { WorldLocations } from '../src/game/worldLocations'

interface CommandRecord {
    message: AdventureClientMessage
    result: AdventureActionResult
    grainBefore: number
    seedsBefore: number
    goldBefore: number
    grainAfter: number
    seedsAfter: number
    locationId: string
}

export class FarmerSimulation {
    public now = 0
    public controller = new EconomyWorkerController('farmer')
    public readonly world: WorldLocations
    public readonly service: AdventureService
    public readonly worker: GameCharacter
    public readonly supplier: GameCharacter
    public readonly clerk = character(
        'npc_friendly_girl_1',
        CENTER_LOCATION_ID,
        {
            x: 576,
            y: 176,
        }
    )
    public readonly characters: GameCharacter[]
    public readonly records: CommandRecord[] = []
    public readonly events: GameEventPayload[] = []
    public readonly locationsVisited = new Set<string>()
    public readonly plot = firstPlot()
    public visibleThreat: GameCharacter | undefined
    public movedPixels = 0
    private readonly room: GameRoom

    public constructor(
        options: {
            seeds?: number
            grain?: number
            failure?: 'missing supplier' | 'blocked route'
        } = {}
    ) {
        const navigation = new NavigationService({
            id: 'farmer-supply-tests',
            width: 96,
            height: 80,
            tileWidth: 16,
            tileHeight: 16,
            solid: Array<boolean>(96 * 80).fill(false),
            solidLayerNames: [],
            cityAreas: { plaza: { x: 560, y: 160, width: 32, height: 32 } },
            cityAnchors: {
                'service.shop': { x: 824, y: 216 },
                'service.guild': { x: 328, y: 264 },
            },
        })
        this.world = new WorldLocations(navigation)
        this.service = new AdventureService({
            now: () => this.now,
            farmRandom: () => 0,
            resourceNodes: [],
            worldObjects: [],
        })
        exhaustInitialRipePlots(this.service, this.world)
        this.worker = character(
            'farmer-worker',
            this.plot.locationId,
            this.plot.position
        )
        this.worker.tags.add('worker.farmer')
        this.worker.tags.add(`worker.city.${CENTER_LOCATION_ID}`)
        if (options.seeds !== undefined) {
            this.worker.inventory.push(
                createItemInstance('wheat_seed', options.seeds)
            )
        }
        if (options.grain !== undefined) {
            this.worker.inventory.push(
                createItemInstance('grain', options.grain)
            )
        }
        this.supplier = character('npc_merchant_1', CENTER_LOCATION_ID, {
            x: 768,
            y: 104,
        })
        this.characters =
            options.failure === 'missing supplier'
                ? [this.worker, this.clerk]
                : [this.worker, this.clerk, this.supplier]
        if (options.failure === 'blocked route') {
            const grid = this.world.get(this.plot.locationId).navigation.grid
            for (let x = 0; x < grid.width; x += 1) {
                grid.solid[60 * grid.width + x] = true
            }
        }
        this.room = {
            adventureForWorkers: () => this.service,
            navigationFor: (actor: GameCharacter) =>
                this.world.get(actor.locationId).navigation,
            findVisibleTarget: () => this.visibleThreat,
            getCharacter: (id: string) =>
                this.characters.find((actor) => actor.id === id),
            charactersFor: (actor: GameCharacter) =>
                this.characters.filter(
                    ({ locationId }) => locationId === actor.locationId
                ),
            requestAdventure: (
                actor: GameCharacter,
                message: AdventureClientMessage,
                at: number
            ) => this.request(actor, message, at),
            publishEvents: (events: GameEventPayload[]) =>
                this.events.push(...events),
        } as unknown as GameRoom
        expect(this.service.farmSupply.beginWork(this.worker, this.now)).toBe(
            true
        )
        this.locationsVisited.add(this.worker.locationId)
    }

    public tick(): void {
        this.now += 100
        this.service.update(
            this.now,
            (id) => this.world.get(id).navigation,
            this.characters
        )
        this.controller.update(this.worker, this.room, this.now)
        const before = { ...this.worker.position }
        const input = this.worker.getMoveInput()
        const next = this.worker.nextPathPoint()
        const intent =
            input.x !== 0 || input.y !== 0 || next === undefined
                ? input
                : {
                      x: next.x - before.x,
                      y: next.y - before.y,
                  }
        advanceCharacter({
            character: this.worker,
            deltaMs: 100,
            now: this.now,
            navigation: this.world.get(this.worker.locationId).navigation,
        })
        this.movedPixels += Math.hypot(
            this.worker.position.x - before.x,
            this.worker.position.y - before.y
        )
        this.world.travel(this.worker, intent, this.now)
        this.events.push(
            ...this.service.advanceFarmSowing(
                this.now,
                (id) => this.world.get(id).navigation
            )
        )
        this.locationsVisited.add(this.worker.locationId)
    }

    public runUntil(predicate: () => boolean, steps = 10_000): void {
        for (let step = 0; step < steps && !predicate(); step += 1) {
            this.tick()
        }
        expect(predicate()).toBe(true)
    }

    public count(itemId: 'grain' | 'wheat_seed'): number {
        return countInventoryItem(this.worker.inventory, itemId)
    }

    public stock(itemId: 'grain' | 'wheat_seed'): number {
        return (
            this.service.economy
                .snapshot(CENTER_LOCATION_ID, this.now)
                ?.rows.find((row) => row.itemId === itemId)?.stock ?? 0
        )
    }

    public stockGrainTo(quantity: number): void {
        const change = quantity - this.stock('grain')
        const updated =
            change > 0
                ? this.service.economy.depositWarehouseMaterials(
                      CENTER_LOCATION_ID,
                      [createItemInstance('grain', change)],
                      'grain',
                      this.now
                  )
                : this.service.economy.consumeWarehouseMaterials(
                      CENTER_LOCATION_ID,
                      { grain: -change },
                      this.now
                  )
        expect(updated).toBe(true)
    }

    public rested(place: string): boolean {
        const activity = readWorkerActivity(this.worker)
        return (
            this.worker.locationId === CENTER_LOCATION_ID &&
            !this.worker.hasPath() &&
            activity?.reason === 'stock_sufficient' &&
            activity.text.includes(place)
        )
    }

    public restoreAccess(): void {
        if (!this.characters.includes(this.supplier)) {
            this.characters.push(this.supplier)
        }
        this.world.get(this.plot.locationId).navigation.grid.solid.fill(false)
    }

    public emptyRetailSeeds(): void {
        const customer = character(
            'seed-customer',
            CENTER_LOCATION_ID,
            this.supplier.position
        )
        this.service.grantGoldOnce(customer.id, 1000, 'retail-test-budget')
        const row = this.service.economy
            .snapshot(CENTER_LOCATION_ID, this.now)
            ?.rows.find((candidate) => candidate.itemId === 'wheat_seed')
        if (row === undefined) {
            throw new Error('Missing seed commodity')
        }
        const total = quoteMarketTrade(row, 'buy', row.stock)
        if (total === null) {
            throw new Error('Missing seed quote')
        }
        const result = this.service.handleResult(
            customer,
            {
                type: 'market_trade',
                npcId: this.supplier.id,
                itemId: 'wheat_seed',
                side: 'buy',
                quantity: row.stock,
                expectedTotal: total,
                requestId: 'empty-retail-seeds',
            },
            [...this.characters, customer],
            this.world.get(CENTER_LOCATION_ID).navigation,
            this.now
        )
        expect(result.accepted).toBe(true)
        expect(this.stock('wheat_seed')).toBe(0)
    }

    private request(
        actor: GameCharacter,
        message: AdventureClientMessage,
        at: number
    ): AdventureActionResult {
        const grainBefore = this.count('grain')
        const seedsBefore = this.count('wheat_seed')
        const goldBefore = this.service.snapshot(actor.id).gold
        const result = this.service.handleResult(
            actor,
            message,
            this.characters,
            this.world.get(actor.locationId).navigation,
            at
        )
        this.records.push({
            message,
            result,
            grainBefore,
            seedsBefore,
            goldBefore,
            grainAfter: this.count('grain'),
            seedsAfter: this.count('wheat_seed'),
            locationId: actor.locationId,
        })
        return result
    }
}

function firstPlot() {
    const plot = FARM_PLOTS[0]
    if (plot === undefined) {
        throw new Error('Missing farm plot')
    }
    return plot
}

function character(
    id: string,
    locationId: string,
    position: { x: number; y: number }
) {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: 'scripted',
        faction: 'peaceful',
        locationId,
        spawnPosition: position,
    })
}

function exhaustInitialRipePlots(
    service: AdventureService,
    world: WorldLocations
) {
    for (const plot of FARM_PLOTS.filter(
        (candidate) => candidate.initiallyRipe === true
    )) {
        const harvester = character(
            `initial-harvester-${plot.id}`,
            plot.locationId,
            plot.position
        )
        expect(
            service.handle(
                harvester,
                { type: 'farm_action', plotId: plot.id, action: 'harvest' },
                [],
                world.get(plot.locationId).navigation,
                0
            )
        ).toHaveLength(1)
    }
}
