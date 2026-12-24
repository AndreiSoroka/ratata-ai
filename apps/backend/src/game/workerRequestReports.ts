import { agentSpeech } from './agentSpeech'
import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import { parkWorkerAtClerk } from './workerClerkParking'
import { fleeWorker, stop } from './workerNavigation'
import type { WorkerIncident } from './workerRequestData'
import { unsafeWorkRoute } from './workerRequestSafety'

export function returnToClerk(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number
): void {
    const clerk = room.getCharacter(incident.clerkId)
    if (clerk?.alive !== true || clerk.tags.has('state.retired')) {
        stop(actor)
        incident.activityReason = 'supplier'
        incident.view.reason = 'Распорядитель сейчас недоступен.'
        return
    }
    const outcome = parkWorkerAtClerk(actor, clerk, room, now)
    if (outcome !== 'arrived') {
        recordClerkTravel(incident, actor, room, now, outcome)
        return
    }
    if (incident.view.stage === 'waiting' || incident.view.stage === 'ready') {
        incident.view.reason =
            incident.view.stage === 'waiting'
                ? (incident.stoneFallback?.waitReason ?? null)
                : null
        return
    }
    publishWorkerReport(incident, actor, clerk, room, now)
}

function recordClerkTravel(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    outcome: 'blocked' | 'moving'
): void {
    if (outcome === 'blocked') {
        if (
            incident.stoneFallback !== undefined &&
            incident.view.stage === 'waiting'
        ) {
            fleeWorker(actor, room, now)
        }
        incident.activityReason = 'route'
        incident.view.reason =
            'Жду доступного отдельного места у распорядителя; путь будет перепроверен.'
    } else if (waitingRoadUnsafe(incident, actor, room, now)) {
        if (!fleeWorker(actor, room, now)) {
            stop(actor)
        }
        incident.activityReason = 'route'
        incident.view.reason = 'Жду безопасного прохода к распорядителю.'
    } else {
        incident.activityIntent =
            incident.view.stage === 'reporting' ? 'report' : 'return'
        incident.view.reason =
            incident.view.stage === 'ready'
                ? 'Рабочая проверка сохранена. Иду к новой позиции распорядителя для сдачи.'
                : 'Иду к отдельному месту ожидания у живого распорядителя.'
    }
}

function waitingRoadUnsafe(
    incident: WorkerIncident,
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    return (
        incident.stoneFallback !== undefined &&
        incident.view.stage === 'waiting' &&
        unsafeWorkRoute(actor, room, now, actor.remainingPath(), true)
    )
}

function publishWorkerReport(
    incident: WorkerIncident,
    actor: GameCharacter,
    clerk: GameCharacter,
    room: GameRoom,
    now: number
): void {
    const firstReport = incident.view.stage === 'reporting'
    incident.published = true
    incident.view.stage = incident.returnReady ? 'ready' : 'waiting'
    incident.view.reason = null
    if (firstReport || incident.returnReady) {
        const report = agentSpeech(
            actor,
            {
                type: 'speak',
                targetId: clerk.id,
                text: firstReport
                    ? threatReport(incident)
                    : 'Я вернулся с участка. Рабочая проверка прошла успешно, награду можно выдать после сдачи.',
            },
            room,
            now
        )
        room.publishEvents(report.events)
    }
}

function threatReport(incident: WorkerIncident): string {
    if (incident.threatArchetype === 'skeleton') {
        return 'На меня напал скелет. Прошу помощи.'
    }
    if (incident.threatArchetype === 'wolf') {
        return 'Из-за волка не могу работать. Прошу помощи.'
    }
    return 'На моём рабочем участке замечена опасность. Прошу помощи.'
}
