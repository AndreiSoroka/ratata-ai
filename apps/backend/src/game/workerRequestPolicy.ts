import {
    type AdventureClientMessage,
    isItemBroken,
} from '@my-game-ratata/contracts'

import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import { canPerformSkillAction } from './skillProgression'
import {
    recordWorkerActivity,
    recordWorkerResult,
    retainWorkerGatherActivity,
} from './workerActivityState'
import { isIssuedFieldWorkerEquipment } from './workerEquipment'
import { approach, stop, WorkerFieldRoute } from './workerNavigation'
import { repairWorker } from './workerRepair'
import { recordWorkerIncidentActivity } from './workerRequestActivity'
import { WORKER_REQUEST_RADIUS, type WorkerIncident } from './workerRequestData'
import { advanceTrialSow, finishWorkerTrial } from './workerRequestProduction'
import { returnToClerk } from './workerRequestReports'
import {
    advanceOriginalOreTrial,
    type WorkerStepResult,
} from './workerRequestWork'
import { advanceTrialSeedVisit } from './workerTrialSeedSupply'

export type AuthorizedWorkerCommand = (
    actor: GameCharacter,
    message: AdventureClientMessage,
    room: GameRoom,
    now: number
) => AdventureActionResult

export interface FallbackWorkerCommands {
    gather: (message: AdventureClientMessage) => AdventureActionResult
    deliver: (merchant: GameCharacter) => AdventureActionResult
}

export function advanceWorkerIncident(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    perform: AuthorizedWorkerCommand,
    fallback: FallbackWorkerCommands
): void {
    const sow = incident.farmSowing
    const checkingSow =
        incident.view.stage === 'working' &&
        sow !== undefined &&
        sow.receipt.state !== 'interrupted'
    if (!checkingSow) {
        delete incident.farmSowing
    }
    const waitingFallback =
        incident.view.stage === 'waiting' && incident.published
            ? incident.stoneFallback
            : undefined
    if (!checkingSow && !canPerformSkillAction(actor, now)) {
        if (
            retainWorkerGatherActivity(
                actor,
                waitingFallback?.stoneId,
                now,
                incident.view.id
            )
        ) {
            return
        }
        recordWorkerActivity(
            actor,
            {
                reason: 'unavailable',
                text: 'Работа временно недоступна из-за состояния персонажа.',
                intent: 'wait',
                worksite: incident.target,
                requestId: incident.view.id,
                stage: incident.view.stage,
            },
            now
        )
        return
    }
    delete incident.activityReason
    delete incident.activityIntent
    delete incident.activityUntil
    delete incident.activityWorksite
    if (
        waitingFallback?.advance(
            incident,
            actor,
            room,
            now,
            fallback.gather,
            fallback.deliver
        ) === true
    ) {
        recordWorkerIncidentActivity(actor, incident, now)
        return
    }
    advanceIncident(incident, actor, room, now, perform)
    recordWorkerIncidentActivity(actor, incident, now)
}

function advanceIncident(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    perform: AuthorizedWorkerCommand
): void {
    if (
        incident.view.stage === 'outbound' ||
        incident.view.stage === 'working'
    ) {
        advanceTrial(incident, actor, room, now, perform)
        return
    }
    if (
        incident.view.stage === 'reporting' ||
        incident.view.stage === 'returning'
    ) {
        if (
            incident.returnReady &&
            room.findVisibleTarget(actor, WORKER_REQUEST_RADIUS, now) !==
                undefined
        ) {
            incident.returnReady = false
            incident.trialPoint = null
            incident.view.reason =
                'Опасность осталась: работник возвращается за помощью.'
        }
        returnToClerk(incident, actor, room, now)
        return
    }
    if (incident.view.stage === 'waiting' || incident.view.stage === 'ready') {
        returnToClerk(incident, actor, room, now)
    } else {
        stop(actor)
    }
}

function advanceTrial(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    perform: AuthorizedWorkerCommand
): void {
    if (
        room.findVisibleTarget(actor, WORKER_REQUEST_RADIUS, now) !== undefined
    ) {
        interruptWorkerTrial(incident, now)
        returnToClerk(incident, actor, room, now)
        return
    }
    if (advanceTrialSow(incident)) {
        return
    }
    const target = incident.target
    const atWorksite = actor.locationId === target.locationId
    if (atWorksite) {
        incident.view.stage = 'working'
    }
    if (
        advanceTrialToolRepair(incident, actor, room, now, perform) ||
        advanceTrialSeedVisit(incident, actor, room, now, perform)
    ) {
        return
    }
    incident.view.reason = null
    if (!atWorksite) {
        if (incident.stoneFallback === undefined) {
            approach(actor, room, target.locationId, target.position)
        } else {
            const route = (incident.oreTrialRoute ??= new WorkerFieldRoute())
            route.advance(
                actor,
                room,
                {
                    id: target.sourceId ?? incident.view.id,
                    locationId: target.locationId,
                    position: target.position,
                },
                36,
                now
            )
        }
        incident.view.reason = hasRoute(actor)
            ? null
            : 'К рабочему участку нет доступного пути.'
        return
    }
    const command = (message: AdventureClientMessage) => {
        const result = perform(actor, message, room, now)
        recordWorkerResult(actor, message.type, result, now)
        return result
    }
    const result =
        incident.stoneFallback === undefined
            ? incident.adapter.advance(actor, room, target, now, command)
            : advanceOriginalOreTrial(actor, room, target, now, command)
    applyTrialStep(incident, actor, result)
}

export function interruptWorkerTrial(
    incident: WorkerIncident,
    now: number
): void {
    incident.threatObservedAt = now
    incident.activityReason = 'threat'
    incident.view.stage = 'returning'
    incident.view.reason =
        'Опасность осталась: работник возвращается за помощью.'
    incident.returnReady = false
    incident.trialPoint = null
    delete incident.seedVisit
    delete incident.farmSowing
}

function applyTrialStep(
    incident: WorkerIncident,
    actor: GameCharacter,
    result: WorkerStepResult
): void {
    incident.view.reason = result.reason
    if (result.block !== undefined) {
        incident.activityReason = result.block
    }
    if (result.until !== undefined) {
        incident.activityUntil = result.until
    }
    if (result.seedPlotId !== undefined && incident.seedAdvanceUsed !== true) {
        incident.seedVisit = { plotId: result.seedPlotId }
    }
    if (result.done) {
        finishWorkerTrial(incident, {
            locationId: actor.locationId,
            position: { ...actor.position },
        })
    }
}

function advanceTrialToolRepair(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    perform: AuthorizedWorkerCommand
): boolean {
    const tool = actor.equipment.weapon
    if (
        incident.view.stage !== 'working' ||
        incident.target.kind !== 'resource' ||
        tool === undefined ||
        !isItemBroken(tool) ||
        !isIssuedFieldWorkerEquipment(actor, tool)
    ) {
        delete incident.toolRepair
        return false
    }
    incident.activityReason = 'repair'
    incident.activityIntent = 'repair'
    incident.view.reason =
        'Для проверки участка чиню рабочий инструмент у кузнеца.'
    const visit = (incident.toolRepair ??= {
        route: new WorkerFieldRoute(),
        nextAt: now,
    })
    if (now >= visit.nextAt) {
        const delay = repairWorker(
            actor,
            room,
            now,
            () => `${incident.view.id}-repair-${String(now)}`,
            visit.route,
            (worker, context, message, at) => {
                const result = perform(worker, message, context, at)
                recordWorkerResult(worker, message.type, result, at)
                return result
            }
        )
        visit.nextAt = now + (delay ?? 0)
    }
    return true
}

function hasRoute(actor: GameCharacter): boolean {
    const input = actor.getMoveInput()
    return actor.hasPath() || input.x !== 0 || input.y !== 0
}
