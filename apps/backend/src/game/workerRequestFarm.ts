import {
    ABANDONED_FARM_PLOTS,
    type FarmPlotSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { farmSowEnergy } from './farmParameters'
import { countInventoryItem } from './inventory'
import { distance } from './math'
import type { GameRoom } from './room'
import { approach } from './workerNavigation'
import { nearbyWorkTargets, workTarget } from './workerRequestData'
import type {
    WorkerCommand,
    WorkerStepResult,
    WorkerWorkAdapter,
} from './workerRequestWork'

const abandonedPlotIds = new Set(ABANDONED_FARM_PLOTS.map(({ id }) => id))

function isWorkerPlot({ id }: FarmPlotSnapshot): boolean {
    return !abandonedPlotIds.has(id)
}

export const farmWorkAdapter: WorkerWorkAdapter = {
    kind: 'farm',
    findTarget(actor, room, now) {
        const plot = room
            .adventureForWorkers()
            .farmSnapshot(actor.locationId, now)
            .filter(isWorkerPlot)
            .sort(
                (a, b) =>
                    distance(actor.position, a.position) -
                    distance(actor.position, b.position)
            )[0]
        return plot === undefined ? undefined : workTarget('farm', plot)
    },
    advance(actor, room, target, now, perform) {
        const plots = nearbyWorkTargets(
            room
                .adventureForWorkers()
                .farmSnapshot(target.locationId, now)
                .filter(isWorkerPlot),
            target
        )
        const available = plots.filter(
            ({ sowingUntil }) => sowingUntil === undefined
        )
        const seeds = countInventoryItem(actor.inventory, 'wheat_seed') > 0
        const plot =
            available.find((entry) => entry.phase === 'ripe') ??
            available.find((entry) => entry.phase === 'bare' && seeds) ??
            available.find((entry) => entry.phase === 'growing') ??
            available[0] ??
            plots[0]
        return plot === undefined
            ? { done: false, reason: 'Рабочая грядка больше не существует.' }
            : farmStep(actor, room, plot, now, perform)
    },
}

function farmStep(
    actor: GameCharacter,
    room: GameRoom,
    plot: FarmPlotSnapshot,
    now: number,
    perform: WorkerCommand
): WorkerStepResult {
    if (plot.sowingUntil !== undefined) {
        return {
            done: false,
            reason: 'Работник ждёт окончания посева на занятой грядке.',
            block: 'plots',
            until: plot.sowingUntil,
        }
    }
    if (!approach(actor, room, plot.locationId, plot.position)) {
        return {
            done: false,
            reason: actor.hasPath()
                ? null
                : 'К рабочей грядке нет доступного пути.',
            ...(actor.hasPath() ? {} : { block: 'route' }),
        }
    }
    if (plot.phase === 'growing') {
        return {
            done: false,
            reason: 'Работник ждёт созревания настоящего урожая.',
            block: 'plots',
            until: plot.readyAt,
        }
    }
    if (now < room.adventureForWorkers().workAvailableAt(actor)) {
        return {
            done: false,
            reason: 'Работник ждёт окончания обычной рабочей паузы.',
            block: 'break',
            until: room.adventureForWorkers().workAvailableAt(actor),
        }
    }
    const sowBlock =
        plot.phase === 'bare' ? inspectTrialSow(actor, plot.id) : undefined
    if (sowBlock !== undefined) {
        return sowBlock
    }
    const result = perform({
        type: 'farm_action',
        plotId: plot.id,
        action: plot.phase === 'bare' ? 'sow' : 'harvest',
    })
    return {
        done: result.accepted && result.farmSowing === undefined,
        reason: result.error,
    }
}

function inspectTrialSow(
    actor: GameCharacter,
    plotId: string
): WorkerStepResult | undefined {
    if (countInventoryItem(actor.inventory, 'wheat_seed') === 0) {
        return {
            done: false,
            block: 'seeds',
            reason: 'Для настоящего посева на проверке нужно семя пшеницы.',
            seedPlotId: plotId,
        }
    }
    if (actor.energy < farmSowEnergy(actor)) {
        return {
            done: false,
            block: 'break',
            reason: 'Работник восстанавливает силы для посева.',
        }
    }
    return undefined
}
