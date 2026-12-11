import {
    type AdventureClientMessage,
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    FARM_ACTION_COOLDOWN_MS,
    FARM_PLOTS,
    FARM_SOW_MS,
    type GameEventPayload,
    type MarketItemId,
    type Vector2,
    type WorkerWorkTarget,
    type WorkRequestSnapshot,
} from '@my-game-ratata/contracts'
import { expect } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import type { AdventureActionResult } from '../src/game/adventureTrading'
import { GameCharacter } from '../src/game/character'
import { EconomyWorkerController } from '../src/game/economyWorkers'
import { createItemInstance, equipDirect } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { NavigationService } from '../src/game/navigation'
import { findVisibleTarget } from '../src/game/queries'
import type { GameRoom } from '../src/game/room'
import { registerFieldWorkerEquipment } from '../src/game/workerEquipment'
import { WorkerRequestService } from '../src/game/workerRequests'
import type { WorkerJob } from '../src/game/workerSpawns'
import { WorldLocations } from '../src/game/worldLocations'

export class WorkerSimulation {
    public now = 0
    public readonly world: WorldLocations
    public readonly adventure: AdventureService
    public readonly requests = new WorkerRequestService()
    public readonly characters = new Map<string, GameCharacter>()
    public readonly worker: GameCharacter
    public readonly enemy: GameCharacter
    public readonly clerk: GameCharacter
    public readonly player: GameCharacter
    public readonly node: AdventureResourceNode
    public readonly worksite: WorkerWorkTarget
    public readonly room: GameRoom
    public movedPixels = 0
    private nextAttack = 0
    public readonly reports: GameEventPayload[] = []
    public readonly commands: Array<{
        message: AdventureClientMessage
        result: AdventureActionResult
        locationId: string
        permitted: boolean
    }> = []
    private readonly controllers = new Map<
        GameCharacter,
        EconomyWorkerController
    >()

    public constructor(
        job: WorkerJob,
        options: {
            genericResource?: boolean
            ironMine?: boolean
            mineRandom?: () => number
            sourceRemaining?: number
            additionalSources?: AdventureResourceNode[]
            attackPosition?: { x: number; y: number }
            worksiteLocationId?: string
            workerStart?: { locationId: string; position: Vector2 }
            workerIdentity?: { id: string; nickname: string }
        } = {}
    ) {
        const navigation = new NavigationService({
            id: 'worker-request-fixture',
            width: 96,
            height: 80,
            tileWidth: 16,
            tileHeight: 16,
            solidLayerNames: [],
            solid: Array<boolean>(96 * 80).fill(false),
        })
        this.world = new WorldLocations(navigation)
        const plot = FARM_PLOTS.find((entry) => entry.locationId === 'map-2-1')
        if (plot === undefined) {
            throw new Error('Missing authored farm')
        }
        const resourceSite = {
            ...plot,
            locationId: options.worksiteLocationId ?? plot.locationId,
        }
        this.node = createResource(job, resourceSite, options)
        this.worksite = {
            kind: job === 'farmer' ? 'farm' : 'resource',
            sourceId: job === 'farmer' ? plot.id : this.node.id,
            locationId: resourceSite.locationId,
            position: { ...plot.position },
        }
        this.adventure = new AdventureService({
            now: () => this.now,
            farmRandom: () => 0,
            ...(options.ironMine === true
                ? {
                      harvestDrops: {
                          random: options.mineRandom ?? (() => 0),
                          drop: () => undefined,
                      },
                  }
                : {}),
            resourceNodes:
                job === 'farmer'
                    ? []
                    : [this.node, ...(options.additionalSources ?? [])],
            worldObjects: [],
        })
        this.adventure.setWorkPermission((actor, message, continuation, now) =>
            this.requests.allowsWork(actor.id, message, continuation, now)
        )
        const start = options.workerStart ?? {
            locationId: plot.locationId,
            position: options.attackPosition ?? {
                x: plot.position.x + 32,
                y: plot.position.y,
            },
        }
        this.worker = actor(
            options.workerIdentity?.id ?? 'worker',
            start.locationId,
            start.position,
            'human',
            options.workerIdentity?.nickname
        )
        this.worker.tags.add(`worker.${job}`)
        this.worker.tags.add(`worker.city.${CENTER_LOCATION_ID}`)
        equipDirect(
            this.worker.equipment,
            createItemInstance(job === 'miner' ? 'pickaxe' : 'axe')
        )
        if (job !== 'farmer') {
            registerFieldWorkerEquipment(this.worker)
        }
        this.enemy = actor(
            'enemy',
            this.worker.locationId,
            { x: this.worker.position.x + 32, y: this.worker.position.y },
            'skeleton'
        )
        this.clerk = actor('npc_friendly_girl_1', CENTER_LOCATION_ID, {
            x: 768,
            y: 56,
        })
        this.player = actor(
            'hero',
            CENTER_LOCATION_ID,
            this.clerk.position,
            'player'
        )
        for (const character of [
            this.worker,
            this.enemy,
            this.clerk,
            this.player,
            actor('npc_merchant_1', CENTER_LOCATION_ID, this.clerk.position),
        ]) {
            this.characters.set(character.id, character)
        }
        this.controllers.set(this.worker, new EconomyWorkerController(job))
        this.room = this.createRoom()
    }

    public addFarmer(id: string): GameCharacter {
        const farmer = actor(id, this.worker.locationId, this.worker.position)
        farmer.tags.add('worker.farmer')
        farmer.tags.add(`worker.city.${CENTER_LOCATION_ID}`)
        this.characters.set(farmer.id, farmer)
        this.controllers.set(farmer, new EconomyWorkerController('farmer'))
        return farmer
    }

    public addSmith(): GameCharacter {
        const smith = actor('npc_smith_1', CENTER_LOCATION_ID, {
            x: this.clerk.position.x + 80,
            y: this.clerk.position.y + 32,
        })
        this.characters.set(smith.id, smith)
        return smith
    }

    private createRoom(): GameRoom {
        return {
            workerRequests: this.requests,
            construction: { activeTarget: () => undefined },
            adventureForWorkers: () => this.adventure,
            navigationFor: ({
                locationId,
            }: Pick<GameCharacter, 'locationId'>) =>
                this.world.get(locationId).navigation,
            getCharacter: (id: string) => this.characters.get(id),
            charactersFor: (actor: GameCharacter) =>
                [...this.characters.values()].filter(
                    (character) => character.locationId === actor.locationId
                ),
            scenarioEnvironment: (actor: GameCharacter) => ({
                items: this.world
                    .get(actor.locationId)
                    .inventory.snapshotItems(),
            }),
            findVisibleTarget: (
                observer: GameCharacter,
                radius: number,
                now: number
            ) =>
                findVisibleTarget(
                    this.characters.values(),
                    this.world.get(observer.locationId).navigation,
                    observer,
                    radius,
                    now
                ),
            requestAdventure: (
                worker: GameCharacter,
                message: AdventureClientMessage,
                now: number
            ) => {
                const permitted = this.requests.allowsWork(worker.id, message)
                const result = permitted
                    ? this.adventure.handleResult(
                          worker,
                          message,
                          [...this.characters.values()],
                          this.world.get(worker.locationId).navigation,
                          now
                      )
                    : {
                          accepted: false,
                          error: 'Работник ожидает помощи.',
                          events: [],
                      }
                this.commands.push({
                    message,
                    result,
                    locationId: worker.locationId,
                    permitted,
                })
                return result
            },
            publishEvents: (events: GameEventPayload[]) => {
                this.reports.push(
                    ...events.filter(({ kind }) => kind === 'chat')
                )
            },
        } as unknown as GameRoom
    }

    public prepareFarm(phase: 'bare' | 'growing'): void {
        const sowAt = this.now + FARM_ACTION_COOLDOWN_MS
        for (const plot of this.adventure.farmSnapshot(
            this.worksite.locationId,
            this.now
        )) {
            const farmer = actor(
                `fixture-farmer-${plot.id}`,
                plot.locationId,
                plot.position
            )
            const command = (action: 'harvest' | 'sow') =>
                this.adventure.handleResult(
                    farmer,
                    { type: 'farm_action', plotId: plot.id, action },
                    [farmer],
                    this.world.get(plot.locationId).navigation,
                    this.now
                )
            if (plot.phase === 'ripe') {
                expect(command('harvest').accepted).toBe(true)
            }
            if (phase === 'growing') {
                farmer.inventory.push(createItemInstance('wheat_seed'))
                expect(
                    this.adventure.handleResult(
                        farmer,
                        { type: 'farm_action', plotId: plot.id, action: 'sow' },
                        [farmer],
                        this.world.get(plot.locationId).navigation,
                        sowAt
                    ).accepted
                ).toBe(true)
            }
        }
        if (phase === 'growing') {
            this.now = sowAt + FARM_SOW_MS
            this.adventure.advanceFarmSowing(
                this.now,
                (id) => this.world.get(id).navigation
            )
        }
    }

    public current(): WorkRequestSnapshot {
        const request = this.requests.snapshot('worker-request-1')
        if (request === null) {
            throw new Error('Missing fixture request')
        }
        return request
    }

    public tick(): void {
        this.now += 50
        this.adventure.update(
            this.now,
            (id) => this.world.get(id).navigation,
            this.characters.values()
        )
        this.requests.reconcile(this.characters, this.now)
        for (const [worker, controller] of this.controllers) {
            controller.update(worker, this.room, this.now)
            this.moveWorker(worker)
        }
        this.room.publishEvents(
            this.adventure.advanceFarmSowing(
                this.now,
                (id) => this.world.get(id).navigation
            )
        )
    }

    private moveWorker(worker: GameCharacter): void {
        const point = worker.nextPathPoint()
        const input = worker.getMoveInput()
        const intent =
            input.x !== 0 || input.y !== 0 || point === undefined
                ? input
                : {
                      x: point.x - worker.position.x,
                      y: point.y - worker.position.y,
                  }
        const before = { ...worker.position }
        advanceCharacter({
            character: worker,
            now: this.now,
            deltaMs: 50,
            navigation: this.world.get(worker.locationId).navigation,
        })
        this.movedPixels += Math.hypot(
            worker.position.x - before.x,
            worker.position.y - before.y
        )
        this.world.travel(worker, intent, this.now)
    }

    public until(predicate: () => boolean): void {
        for (let tick = 0; tick < 3500; tick += 1) {
            if (predicate()) {
                return
            }
            this.tick()
        }
        throw new Error(
            `Fixture deadline: ${JSON.stringify(this.current())} position=${JSON.stringify(this.worker.position)}`
        )
    }

    public publish(): void {
        this.attack()
        this.tick()
        this.enemy.alive = false
        this.until(() => this.requests.list().length === 1)
    }

    public attack(
        attacker = this.enemy,
        worker = this.worker
    ): GameEventPayload {
        const event: GameEventPayload = {
            kind: 'miss',
            actionId: `${attacker.id}-attack-${String(++this.nextAttack)}`,
            actorId: attacker.id,
            targetId: worker.id,
        }
        this.observeCombat(event)
        return event
    }

    public observeCombat(...events: GameEventPayload[]): void {
        this.requests.observeSkeletonAttacks(
            events,
            this.room,
            this.now,
            (actor) => this.controllers.get(actor)
        )
    }

    public accept(): void {
        expect(
            this.requests.accept(
                this.current().id,
                'solo:hero',
                new Set([this.player.id]),
                this.characters,
                this.now
            )
        ).toBeNull()
    }

    public report(): string | null {
        return this.requests.report(
            this.current().id,
            'solo:hero',
            this.player,
            this.room,
            this.now
        )
    }

    public stock(itemId: MarketItemId): number {
        return (
            this.adventure.economy
                .snapshot(CENTER_LOCATION_ID, this.now)
                ?.rows.find((row) => row.itemId === itemId)?.stock ?? 0
        )
    }
}

function actor(
    id: string,
    locationId: string,
    position: { x: number; y: number },
    kind: 'human' | 'skeleton' | 'player' = 'human',
    nickname = id
): GameCharacter {
    return new GameCharacter({
        id,
        nickname,
        locationId,
        spawnPosition: { ...position },
        archetype: kind === 'skeleton' ? 'skeleton' : 'human',
        controllerKind: kind === 'player' ? 'network_player' : 'scripted',
        faction: kind === 'skeleton' ? 'monsters' : 'peaceful',
        mortal: true,
    })
}

function createResource(
    job: WorkerJob,
    plot: { locationId: string; position: { x: number; y: number } },
    options: {
        genericResource?: boolean
        ironMine?: boolean
        sourceRemaining?: number
    }
): AdventureResourceNode {
    const node: AdventureResourceNode = {
        id: 'work-resource',
        kind:
            options.ironMine === true
                ? 'iron_ore'
                : job === 'miner'
                  ? 'stone'
                  : 'wood',
        source: job === 'miner' ? 'stone' : 'tree',
        phase: 'ready',
        remaining: options.sourceRemaining ?? 8,
        locationId: plot.locationId,
        position: { ...plot.position },
        bounds: {
            x: plot.position.x - 8,
            y: plot.position.y - 16,
            width: 16,
            height: 16,
        },
        collisionBounds: {
            x: plot.position.x - 8,
            y: plot.position.y - 16,
            width: 16,
            height: 16,
        },
    }
    if (options.genericResource === true) {
        delete node.source
        delete node.bounds
        delete node.collisionBounds
    }
    return node
}
