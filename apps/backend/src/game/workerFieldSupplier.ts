import type { AdventureResourceNode } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { availableItemQuantity } from './rewardReservations'
import type { GameRoom } from './room'
import { recordWorkerActivity, recordWorkerResult } from './workerActivityState'
import { WorkerFieldRest } from './workerFieldRest'
import { WorkerFieldWorksite } from './workerFieldWorksite'
import { gatherWorkerBrushwood, pickUpWorkerMaterial } from './workerForaging'
import {
    hasMedicinalWorkerCargo,
    WorkerHerbDelivery,
} from './workerHerbDelivery'
import { WorkerHerbForaging } from './workerHerbForaging'
import { approachCharacter, stop, WorkerFieldRoute } from './workerNavigation'
import {
    type FieldSupplierJob,
    type FieldSupplyDemand,
    fieldSupplyDemand,
    fieldSupplyItems,
    supplyMerchantId,
} from './workerSupplies'

export class WorkerFieldSupplier {
    private readonly worksite: WorkerFieldWorksite
    private readonly route = new WorkerFieldRoute()
    private readonly rest = new WorkerFieldRest()
    private readonly herbForaging = new WorkerHerbForaging()
    private returning = false
    private gatheredBrushwood = false
    private deliveringHerbs = false
    private readonly herbDelivery = new WorkerHerbDelivery()

    public constructor(private readonly job: FieldSupplierJob) {
        this.worksite = new WorkerFieldWorksite(job)
    }

    public get selected(): AdventureResourceNode | undefined {
        return this.worksite.selected
    }

    public clearWorksite(): void {
        this.worksite.clearWorksite()
    }

    public cancelHerbDetour(actor: GameCharacter): void {
        this.herbForaging.cancel(actor)
    }

    public update(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        repair: (route: WorkerFieldRoute) => boolean
    ): void {
        if (
            actor.isActionLocked(now) ||
            now < room.adventureForWorkers().workAvailableAt(actor)
        ) {
            return
        }
        if (this.herbForaging.advance(actor, room, now)) {
            return
        }
        const demand = fieldSupplyDemand(actor, room, this.job, now)
        if (demand === undefined) {
            waitForSupply(
                actor,
                now,
                'unavailable',
                'Городской склад недоступен.'
            )
            return
        }
        if (
            this.worksite.plant(actor, room, now) ||
            this.advanceDelivery(actor, room, now, demand) ||
            repair(this.route) ||
            this.rest.waitForTimberTrip(
                actor,
                room,
                demand,
                this.selected !== undefined,
                now
            )
        ) {
            return
        }
        if (demand.material === undefined && this.selected === undefined) {
            this.restInTown(actor, room, demand.cityId, now)
            return
        }
        this.work(actor, room, now, demand)
    }

    private work(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        demand: FieldSupplyDemand
    ): void {
        const hadWorksite = this.selected !== undefined
        const progress = this.worksite.gather(actor, room, now, demand)
        if (progress === 'working' || progress === 'travel') {
            this.rest.beginFieldWork(demand.material, hadWorksite, now)
            if (progress === 'travel') {
                this.collectHerbsEnRoute(actor, room, now)
            }
            return
        }
        this.returning =
            progress === 'depleted' ||
            this.hasCargo(actor) ||
            (hadWorksite && hasMedicinalWorkerCargo(actor))
        if (
            !this.returning &&
            progress === 'no_source' &&
            demand.material === 'iron_ore'
        ) {
            this.restInTown(actor, room, demand.cityId, now)
        }
    }

    private collectHerbsEnRoute(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): void {
        if (this.job === 'lumberjack' && actor.id === 'npc_lumberjack_1') {
            this.herbForaging.consider(actor, room, now)
        }
    }

    private advanceDelivery(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        demand: FieldSupplyDemand
    ): boolean {
        if (this.deliveringHerbs) {
            return this.advanceHerbDelivery(actor, room, demand.cityId, now)
        }
        this.pickUpCargo(actor, room, now)
        const cargo = this.hasCargo(actor)
        this.returning ||= this.selected === undefined && cargo
        if (!this.returning) {
            return false
        }
        if (this.forageAtWorksite(actor, room, now)) {
            return true
        }
        this.clearWorksite()
        if (cargo) {
            this.deliver(actor, room, demand.cityId, now)
            return true
        }
        if (hasMedicinalWorkerCargo(actor)) {
            this.deliveringHerbs = true
            return this.advanceHerbDelivery(actor, room, demand.cityId, now)
        }
        this.finishTrip()
        return false
    }

    private advanceHerbDelivery(
        actor: GameCharacter,
        room: GameRoom,
        cityId: string,
        now: number
    ): true {
        if (!this.herbDelivery.advance(actor, room, cityId, now)) {
            this.finishTrip()
        } else if (actor.locationId !== cityId) {
            this.collectHerbsEnRoute(actor, room, now)
        }
        return true
    }

    private pickUpCargo(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): void {
        if (this.job === 'lumberjack') {
            if (this.returning || this.selected !== undefined) {
                pickUpWorkerMaterial(actor, room, 'brushwood', now)
                pickUpWorkerMaterial(actor, room, 'food', now)
            }
            return
        }
        if (
            this.selected?.kind === 'stone' &&
            this.selected.locationId === actor.locationId
        ) {
            pickUpWorkerMaterial(actor, room, 'iron_ore', now)
        }
    }

    private hasCargo(actor: GameCharacter): boolean {
        return fieldSupplyItems[this.job].some(
            (itemId) => availableItemQuantity(actor.inventory, itemId) > 0
        )
    }

    private forageAtWorksite(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): boolean {
        if (
            this.job !== 'lumberjack' ||
            this.gatheredBrushwood ||
            this.selected?.locationId !== actor.locationId
        ) {
            return false
        }
        this.gatheredBrushwood = true
        return gatherWorkerBrushwood(actor, room, now)
    }

    private deliver(
        actor: GameCharacter,
        room: GameRoom,
        cityId: string,
        now: number
    ): void {
        const merchant = room.getCharacter(supplyMerchantId)
        if (
            merchant?.alive !== true ||
            merchant.locationId !== cityId ||
            merchant.tags.has('state.retired')
        ) {
            waitForSupply(
                actor,
                now,
                'supplier',
                'Городской торговец сейчас недоступен.'
            )
            return
        }
        const cargo = this.job === 'miner' ? 'камень и руду' : 'лесные припасы'
        recordWorkerActivity(
            actor,
            {
                reason: 'working',
                text: `Доставляю ${cargo} на городской склад.`,
                intent: 'deliver',
            },
            now
        )
        if (actor.locationId !== merchant.locationId) {
            this.route.advance(actor, room, merchant, 36, now)
            this.collectHerbsEnRoute(actor, room, now)
            return
        }
        if (!approachCharacter(actor, room, merchant, true)) {
            this.collectHerbsEnRoute(actor, room, now)
            return
        }
        const result = room
            .adventureForWorkers()
            .deliverWorkerSupplies(
                actor,
                merchant,
                room.navigationFor(actor),
                now
            )
        recordWorkerResult(actor, 'worker_delivery', result, now)
        if (result.accepted) {
            if (hasMedicinalWorkerCargo(actor)) {
                this.deliveringHerbs = true
            } else {
                this.finishTrip()
            }
        }
    }

    private restInTown(
        actor: GameCharacter,
        room: GameRoom,
        cityId: string,
        now: number
    ): void {
        this.clearWorksite()
        this.finishTrip()
        const place = this.rest.advance(actor, room, cityId, now)
        const material = this.job === 'miner' ? 'камня' : 'древесины'
        recordWorkerActivity(
            actor,
            {
                reason: 'stock_sufficient',
                text:
                    place === ''
                        ? `Городской запас ${material} пополнен.`
                        : `Запас ${material} пополнен, отдыхаю ${place}.`,
                intent: 'wait',
            },
            now
        )
    }

    private finishTrip(): void {
        this.returning = false
        this.gatheredBrushwood = false
        this.deliveringHerbs = false
        this.herbDelivery.reset()
    }
}

function waitForSupply(
    actor: GameCharacter,
    now: number,
    reason: 'supplier' | 'unavailable',
    text: string
): void {
    stop(actor)
    recordWorkerActivity(actor, { reason, text, intent: 'wait' }, now)
}
