import {
    CENTER_LOCATION_ID,
    type MarketRow,
    quoteMarketTrade,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { CharacterController } from './controllers'
import { stopFieldWorkEnergyWait } from './fieldWorkRecovery'
import type { GameRoom } from './room'
import { canPerformSkillAction } from './skillProgression'
import {
    recordWorkerActivity,
    retainWorkerGatherActivity,
} from './workerActivityState'
import { executeWorkerAdventure, workerDecisionMs } from './workerCommands'
import { farmerDeliveryCount, WorkerFarm } from './workerFarm'
import { delayGrainDelivery } from './workerFarmActivity'
import { WorkerFieldSupplier } from './workerFieldSupplier'
import { WorkerMeals } from './workerMeals'
import {
    approachCharacter,
    fleeWorker,
    type WorkerFieldRoute,
} from './workerNavigation'
import { repairWorker } from './workerRepair'
import { resourceWorkTarget } from './workerRequestData'
import type { WorkerJob } from './workerSpawns'
/** The controller chooses work; every harvest, sale, repair and planting uses ordinary commands. */
export class EconomyWorkerController implements CharacterController {
    private nextDecisionAt = 0
    private nextIncidentAt = 0
    private initialized = false
    private readonly farming = new WorkerFarm()
    private readonly meals = new WorkerMeals()
    private requestIndex = 0
    private readonly supplier: WorkerFieldSupplier | undefined

    public constructor(public readonly job: WorkerJob) {
        this.supplier =
            job === 'farmer' ? undefined : new WorkerFieldSupplier(job)
    }

    public update(actor: GameCharacter, room: GameRoom, now: number): void {
        const service = room.adventureForWorkers()
        if (!this.initialized) {
            service.grantGoldOnce(actor.id, 20, `worker-start-${actor.id}`)
            this.initialized = true
        }
        if (now < this.nextDecisionAt) {
            return
        }
        this.nextDecisionAt = now + workerDecisionMs
        if (this.interrupted(actor, room, now)) {
            this.supplier?.cancelHerbDetour(actor)
            if (this.job !== 'farmer') {
                stopFieldWorkEnergyWait(actor, this.job, now)
            }
            return
        }
        if (
            this.meals.advance(actor, room, now) ||
            this.meals.waitInTown(actor, room, now, () =>
                this.deliverBeforeMeal(actor, room, now)
            )
        ) {
            return
        }
        if (this.supplier !== undefined) {
            this.supplier.update(actor, room, now, (route) =>
                this.repair(actor, room, now, route)
            )
            return
        }
        if (this.deliver(actor, room, now)) {
            return
        }
        if (this.repair(actor, room, now)) {
            return
        }
        this.farming.update(actor, room, now)
    }

    private deliverBeforeMeal(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): boolean {
        if (this.supplier === undefined) {
            return this.deliver(actor, room, now, true)
        }
        if (!this.supplier.hasCargo(actor)) {
            return false
        }
        this.supplier.deliver(actor, room, actor.spawnLocationId, now)
        return true
    }

    private deliver(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        deliverAvailable = false
    ): boolean {
        const merchant = room.getCharacter('npc_merchant_1')
        const market = room
            .adventureForWorkers()
            .economy.snapshot(merchant?.locationId ?? CENTER_LOCATION_ID, now)
        const available = farmerDeliveryCount(actor)
        const row = market?.rows.find((entry) => entry.itemId === 'grain')
        if (
            row === undefined ||
            delayGrainDelivery(
                actor,
                room,
                row,
                available,
                deliverAvailable,
                this.farming.resting
            )
        ) {
            return false
        }
        if (row.stock < row.target) {
            this.farming.resume()
        }
        if (merchant?.alive !== true) {
            recordWorkerActivity(
                actor,
                {
                    reason: 'supplier',
                    text: 'Не могу сдать продукцию: городской торговец сейчас недоступен.',
                    intent: 'deliver',
                },
                now
            )
            return true
        }
        recordWorkerActivity(
            actor,
            {
                reason: 'working',
                text: `Доставляю настоящую продукцию торговцу ${merchant.nickname}.`,
                intent: 'deliver',
            },
            now
        )
        if (!approachCharacter(actor, room, merchant)) {
            return true
        }
        this.sellGrain(actor, room, merchant, row, available, now)
        return true
    }

    private sellGrain(
        actor: GameCharacter,
        room: GameRoom,
        merchant: GameCharacter,
        row: MarketRow,
        available: number,
        now: number
    ): void {
        const quantity = Math.min(available, row.capacity - row.stock)
        const total = quoteMarketTrade(row, 'sell', quantity)
        if (total === null) {
            this.nextDecisionAt = now + 5000
            return
        }
        executeWorkerAdventure(
            actor,
            room,
            {
                type: 'market_trade',
                npcId: merchant.id,
                side: 'sell',
                itemId: row.itemId,
                quantity,
                expectedTotal: total,
                requestId: this.requestId(actor),
            },
            now
        )
    }

    private repair(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        route?: WorkerFieldRoute
    ): boolean {
        const delay = repairWorker(
            actor,
            room,
            now,
            () => this.requestId(actor),
            route
        )
        if (delay === undefined) {
            return false
        }
        this.nextDecisionAt = now + delay
        return true
    }

    private requestId(actor: GameCharacter): string {
        return `work-${actor.id}-${String(this.requestIndex++)}`
    }

    public advanceIncident(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): boolean {
        if (!Object.hasOwn(room, 'workerRequests')) {
            return false
        }
        if (now < this.nextIncidentAt) {
            const request = room.workerRequests.forWorker(actor.id)
            return (
                request !== null &&
                request.stage !== 'completed' &&
                request.stage !== 'cancelled'
            )
        }
        this.nextIncidentAt = now + workerDecisionMs
        const site = Object.hasOwn(room, 'construction')
            ? room.construction.activeTarget(actor)
            : undefined
        if (site !== undefined) {
            room.workerRequests.updateWorker(actor, 'builder', room, now, site)
            return true
        }
        if (this.job === 'farmer') {
            room.adventureForWorkers().farmSupply.reconcile(actor)
        }
        return room.workerRequests.updateWorker(
            actor,
            this.job,
            room,
            now,
            this.incidentTarget,
            () => this.supplier?.clearWorksite()
        )
    }

    public get incidentTarget() {
        return this.supplier === undefined
            ? this.farming.target
            : resourceWorkTarget(this.supplier.selected)
    }

    private interrupted(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): boolean {
        if (this.advanceIncident(actor, room, now)) {
            this.farming.resume()
            return true
        }
        const sowing = room.adventureForWorkers().pendingFarmSow(actor)
        if (sowing !== undefined) {
            recordWorkerActivity(
                actor,
                {
                    reason: 'working',
                    text: 'Сею пшеницу.',
                    intent: 'sow',
                    until: sowing.completesAt,
                },
                now
            )
            return true
        }
        if (!canPerformSkillAction(actor, now)) {
            if (
                retainWorkerGatherActivity(
                    actor,
                    this.supplier?.selected?.id,
                    now
                )
            ) {
                return true
            }
            recordWorkerActivity(
                actor,
                {
                    reason: 'unavailable',
                    text: 'Обычное рабочее действие сейчас недоступно состоянию персонажа.',
                    intent: 'wait',
                },
                now
            )
            return true
        }
        const fleeing = fleeWorker(actor, room, now, false)
        if (fleeing) {
            recordWorkerActivity(
                actor,
                {
                    reason: 'threat',
                    text: 'Сейчас вижу опасность и отхожу от неё.',
                    intent: 'return',
                    danger: { status: 'observed', observedAt: now },
                },
                now
            )
        }
        return fleeing
    }
}
