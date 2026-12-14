import {
    FARM_LOCATION_ID,
    FARM_PLOTS,
    FARM_SOW_SEEDS,
    type FarmPlotSnapshot,
    type MarketRow,
    type WorkerActivitySnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { assignedFarmCity } from './cityFarmSupplyData'
import { countInventoryItem } from './inventory'
import { availableItemQuantity } from './rewardReservations'
import type { GameRoom } from './room'
import { recordWorkerActivity } from './workerActivityState'
import type { WorkerFieldRest } from './workerFieldRest'
import { sourceCost, type WorkerFieldRoute } from './workerNavigation'

export const farmWorkerApproachRange = 36

export function freeFarmPlot(plot: FarmPlotSnapshot): boolean {
    return plot.phase === 'bare' && plot.sowingUntil === undefined
}

export function sortedFarmPlots(
    actor: GameCharacter,
    room: GameRoom,
    now: number
) {
    const plots = room.adventureForWorkers().farmSnapshot(FARM_LOCATION_ID, now)
    return FARM_PLOTS.map(({ id }) =>
        plots.find((candidate) => candidate.id === id)
    )
        .filter((plot) => plot !== undefined)
        .sort((a, b) => sourceCost(actor, a) - sourceCost(actor, b))
}

export function chooseSowBeforeDelivery(
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    route: WorkerFieldRoute
): { plot: FarmPlotSnapshot; arrived: boolean } | undefined {
    const { farmSupply } = room.adventureForWorkers()
    if (
        actor.locationId !== FARM_LOCATION_ID ||
        availableItemQuantity(actor.inventory, 'wheat_seed') < FARM_SOW_SEEDS ||
        farmSupply.workStatus(actor, now) !== undefined
    ) {
        return undefined
    }
    const plots = sortedFarmPlots(actor, room, now).filter(freeFarmPlot)
    const activeTarget = route.activeTarget(
        actor,
        room.navigationFor(actor),
        farmWorkerApproachRange
    )
    const current = plots.find(({ id }) => id === activeTarget)
    const candidates =
        current === undefined
            ? plots
            : [current, ...plots.filter((plot) => plot !== current)]
    for (const plot of candidates) {
        const arrived = route.advance(
            actor,
            room,
            plot,
            farmWorkerApproachRange,
            now
        )
        if (arrived || actor.hasPath()) {
            return farmSupply.beginWork(actor, now)
                ? { plot, arrived }
                : undefined
        }
    }
    return undefined
}

export function restFarmWorker(
    actor: GameCharacter,
    room: GameRoom,
    rest: WorkerFieldRest,
    status: WorkerActivitySnapshot,
    now: number
): boolean {
    const cityId = assignedFarmCity(actor)
    if (
        cityId === undefined ||
        (status.reason !== 'stock_sufficient' && status.reason !== 'break')
    ) {
        return false
    }
    const place = rest.advance(actor, room, cityId, now)
    recordWorkerActivity(
        actor,
        {
            ...status,
            text:
                place === '' ? status.text : `${status.text} Отдыхаю ${place}.`,
        },
        now
    )
    return true
}

export function waitForFarmPlot(
    actor: GameCharacter,
    plot: FarmPlotSnapshot,
    now: number
): boolean {
    if (plot.phase !== 'growing' && plot.sowingUntil === undefined) {
        return false
    }
    recordFarmPlotWait(
        actor,
        plot,
        'plots',
        plot.sowingUntil === undefined
            ? `Жду роста посевов на грядке «${plot.name}».`
            : `Жду окончания посева на грядке «${plot.name}».`,
        now,
        plot.sowingUntil ?? plot.readyAt
    )
    return true
}

export function recordFarmPlotWait(
    actor: GameCharacter,
    plot: FarmPlotSnapshot,
    reason: WorkerActivitySnapshot['reason'],
    text: string,
    now: number,
    until?: number
): void {
    recordWorkerActivity(
        actor,
        {
            reason,
            text,
            intent: 'wait',
            worksite: {
                kind: 'farm',
                sourceId: plot.id,
                locationId: plot.locationId,
                position: plot.position,
            },
            ...(until === undefined ? {} : { until }),
        },
        now
    )
}

export function recordFarmPlotIntent(
    actor: GameCharacter,
    plot: FarmPlotSnapshot,
    now: number
): void {
    recordWorkerActivity(
        actor,
        {
            reason: 'working',
            text: `Выбрана ${plot.phase === 'ripe' ? 'зрелая' : plot.phase === 'bare' ? 'свободная' : 'растущая'} грядка «${plot.name}».`,
            intent:
                plot.phase === 'ripe'
                    ? 'harvest'
                    : plot.phase === 'bare'
                      ? 'sow'
                      : 'wait',
            worksite: {
                kind: 'farm',
                sourceId: plot.id,
                locationId: plot.locationId,
                position: plot.position,
            },
        },
        now
    )
}

export function delayGrainDelivery(
    actor: GameCharacter,
    room: GameRoom,
    row: MarketRow,
    available: number,
    deliverAvailable: boolean,
    resting: boolean
): boolean {
    if (available === 0 || row.stock >= row.capacity) {
        return true
    }
    if (deliverAvailable) {
        return false
    }
    const shortage = row.target - row.stock
    if (shortage <= 0) {
        return resting
    }
    const work = room.adventureForWorkers().farmSupply.workSchedule(actor.id)
    return available < shortage && work.remaining > 0 && work.stop === undefined
}

export function farmerDeliveryCount(actor: GameCharacter): number {
    const reserve =
        countInventoryItem(actor.inventory, 'wheat_seed') === 0 ? 1 : 0
    return Math.max(
        0,
        availableItemQuantity(actor.inventory, 'grain') - reserve
    )
}

export function recordGrainDelivery(
    actor: GameCharacter,
    merchant: GameCharacter | undefined,
    now: number
): merchant is GameCharacter {
    const ready = merchant?.alive === true
    recordWorkerActivity(
        actor,
        {
            reason: ready ? 'working' : 'supplier',
            text: ready
                ? `Доставляю настоящую продукцию торговцу ${merchant.nickname}.`
                : 'Не могу сдать продукцию: городской торговец сейчас недоступен.',
            intent: 'deliver',
        },
        now
    )
    return ready
}
