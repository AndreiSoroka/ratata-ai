import {
    type FarmPlotSnapshot,
    type MarketRow,
    type WorkerActivitySnapshot,
    type WorkerWorkTarget,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { farmSowEnergy } from './farmParameters'
import { countInventoryItem } from './inventory'
import type { GameRoom } from './room'
import { scenarioFarmCommand } from './scenarioFarming'
import { recordWorkerActivity } from './workerActivityState'
import { executeWorkerAdventure } from './workerCommands'
import {
    chooseSowBeforeDelivery,
    farmWorkerApproachRange,
    freeFarmPlot,
    recordFarmPlotIntent,
    recordFarmPlotWait,
    restFarmWorker,
    sortedFarmPlots,
    waitForFarmPlot,
} from './workerFarmActivity'
import { WorkerFieldRest } from './workerFieldRest'
import { approachCharacter, stop, WorkerFieldRoute } from './workerNavigation'
import { workTarget } from './workerRequestData'

export class WorkerFarm {
    private readonly fieldRoute = new WorkerFieldRoute()
    private readonly rest = new WorkerFieldRest()
    public target: WorkerWorkTarget | undefined

    public get resting(): boolean {
        return this.rest.waiting
    }

    public resume(): void {
        this.rest.resume()
    }

    public prepareDelivery(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        row: MarketRow,
        beforeMeal: boolean
    ): boolean {
        if (row.stock >= row.target) {
            return true
        }
        this.resume()
        const sow = beforeMeal
            ? undefined
            : chooseSowBeforeDelivery(actor, room, now, this.fieldRoute)
        if (sow === undefined) {
            return true
        }
        this.target = workTarget('farm', sow.plot)
        this.workPlot(actor, room, sow.plot, sow.arrived, now)
        return false
    }

    public update(actor: GameCharacter, room: GameRoom, now: number): void {
        const service = room.adventureForWorkers()
        if (!service.farmSupply.beginWork(actor, now)) {
            this.waitForWork(
                actor,
                room,
                service.farmSupply.workStatus(actor, now) ?? {
                    reason: 'unavailable',
                    text: 'Фермерский выход пока недоступен.',
                    intent: 'wait',
                },
                now
            )
            return
        }
        this.resume()
        const candidates = sortedFarmPlots(actor, room, now)
        const plot = this.selectPlot(actor, room, candidates)
        if (plot === undefined) {
            const exists = candidates.length > 0
            this.finish(actor, room, now, {
                reason: exists ? 'seeds' : 'plots',
                text: exists
                    ? 'Нет зрелого урожая, семян или доступного аванса семян для выбора грядки.'
                    : 'Настоящих доступных грядок сейчас нет.',
                intent: 'wait',
            })
            return
        }
        this.target = workTarget('farm', plot)
        if (
            freeFarmPlot(plot) &&
            countInventoryItem(actor.inventory, 'wheat_seed') === 0
        ) {
            this.supply(actor, room, plot.id, now)
            return
        }
        const arrived = this.fieldRoute.advance(
            actor,
            room,
            plot,
            farmWorkerApproachRange,
            now
        )
        if (!arrived && hasNoRoute(actor)) {
            this.finish(actor, room, now, {
                reason: 'route',
                text: 'К выбранной грядке нет доступного пути.',
                intent: 'wait',
            })
            return
        }
        this.workPlot(actor, room, plot, arrived, now)
    }

    private workPlot(
        actor: GameCharacter,
        room: GameRoom,
        plot: FarmPlotSnapshot,
        arrived: boolean,
        now: number
    ): void {
        if (!arrived) {
            if (actor.hasPath()) {
                recordFarmPlotIntent(actor, plot, now)
            }
            return
        }
        if (waitForFarmPlot(actor, plot, now)) {
            return
        }
        const availableAt = room.adventureForWorkers().workAvailableAt(actor)
        if (now < availableAt) {
            recordFarmPlotWait(
                actor,
                plot,
                'break',
                'Жду короткую паузу между рабочими действиями.',
                now,
                availableAt
            )
            return
        }
        recordFarmPlotIntent(actor, plot, now)
        const action = plot.phase === 'bare' ? 'sow' : 'harvest'
        if (action === 'sow' && actor.energy < farmSowEnergy(actor)) {
            recordFarmPlotWait(
                actor,
                plot,
                'break',
                'Восстанавливаю силы для посева.',
                now
            )
            return
        }
        const result = executeWorkerAdventure(
            actor,
            room,
            scenarioFarmCommand({ plotId: plot.id, action }),
            now
        )
        if (!result.accepted) {
            this.failedPlot(actor, room, action, result.error, now)
        }
    }

    private waitForWork(
        actor: GameCharacter,
        room: GameRoom,
        status: WorkerActivitySnapshot,
        now: number
    ): void {
        if (restFarmWorker(actor, room, this.rest, status, now)) {
            this.target = undefined
            return
        }
        stop(actor)
        recordWorkerActivity(actor, status, now)
    }

    private failedPlot(
        actor: GameCharacter,
        room: GameRoom,
        action: 'sow' | 'harvest',
        error: string | null,
        now: number
    ): void {
        const status: WorkerActivitySnapshot = {
            reason: error?.includes('рюкзак') === true ? 'bag' : 'unavailable',
            text: error ?? 'Рабочее действие пока не выполнено.',
            intent: action,
            ...(this.target === undefined ? {} : { worksite: this.target }),
        }
        if (action === 'harvest') {
            this.finish(actor, room, now, status)
        } else {
            recordWorkerActivity(actor, status, now)
        }
    }

    private selectPlot(
        actor: GameCharacter,
        room: GameRoom,
        candidates: readonly FarmPlotSnapshot[]
    ) {
        const canSow =
            countInventoryItem(actor.inventory, 'wheat_seed') > 0 ||
            room.adventureForWorkers().farmSupply.canSupply(actor.id)
        return (
            candidates.find((plot) => plot.phase === 'ripe') ??
            (canSow ? candidates.find(freeFarmPlot) : undefined) ??
            candidates.find(
                (plot) =>
                    plot.phase === 'growing' || plot.sowingUntil !== undefined
            )
        )
    }

    private supply(
        actor: GameCharacter,
        room: GameRoom,
        plotId: string,
        now: number
    ): void {
        const service = room.adventureForWorkers()
        const supplierId = service.farmSupply.supplierId(actor)
        const supplier =
            supplierId === undefined ? undefined : room.getCharacter(supplierId)
        if (supplier?.alive !== true) {
            this.finish(actor, room, now, {
                reason: 'supplier',
                text: 'Городской поставщик семян сейчас недоступен.',
                intent: 'wait',
            })
            return
        }
        recordWorkerActivity(
            actor,
            {
                reason: 'working',
                text: `Иду к поставщику ${supplier.nickname} за настоящим авансом семян для выбранной грядки.`,
                intent: 'get_seed',
                ...(this.target === undefined ? {} : { worksite: this.target }),
            },
            now
        )
        if (!approachCharacter(actor, room, supplier)) {
            if (hasNoRoute(actor)) {
                this.finish(actor, room, now, {
                    reason: 'route',
                    text: 'К поставщику семян нет доступного пути.',
                    intent: 'wait',
                })
            }
            return
        }
        const result = executeWorkerAdventure(
            actor,
            room,
            {
                type: 'farm_supply',
                npcId: supplier.id,
                plotId,
                requestId: `farm-supply-${actor.id}-${String(now)}`,
            },
            now
        )
        if (!result.accepted) {
            this.finish(actor, room, now, {
                reason:
                    result.error?.includes('рюкзак') === true ? 'bag' : 'seeds',
                text: result.error ?? 'Поставщик не выдал аванс семян.',
                intent: 'wait',
            })
        }
    }

    private finish(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        reason: WorkerActivitySnapshot
    ): void {
        const status = {
            ...reason,
            ...(this.target === undefined ? {} : { worksite: this.target }),
        }
        const supply = room.adventureForWorkers().farmSupply
        if (
            ['route', 'supplier', 'plots', 'unavailable'].includes(
                reason.reason
            )
        ) {
            supply.pauseWork(actor.id, status, now + 1000)
            status.until = now + 1000
        } else {
            supply.finishWork(actor.id, status)
        }
        stop(actor)
        recordWorkerActivity(actor, status, now)
    }
}

export function hasNoRoute(actor: GameCharacter): boolean {
    const input = actor.getMoveInput()
    return !actor.hasPath() && input.x === 0 && input.y === 0
}
