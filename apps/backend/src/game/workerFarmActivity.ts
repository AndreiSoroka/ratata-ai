import type { MarketRow } from '@my-game-ratata/contracts'
import type {
    FarmPlotSnapshot,
    WorkerActivitySnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { assignedFarmCity } from './cityFarmSupplyData'
import type { GameRoom } from './room'
import { recordWorkerActivity } from './workerActivityState'
import type { WorkerFieldRest } from './workerFieldRest'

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
            text: `Выбрана ${plot.phase === 'ripe' ? 'зрелая' : plot.phase === 'bare' ? 'свободная' : 'растущая'} грядка «${plot.name}». Сначала выбираю зрелый урожай на известных фермах, затем сею.`,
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
