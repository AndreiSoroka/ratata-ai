import {
    type AgentDecision,
    PUBLIC_SPEECH_RADIUS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import type { NpcHeardSpeech } from '../game/roomNpcConversations'
import { canConverseWithNpc } from '../game/socialSpeech'
import type { NpcAiDiagnostics } from './diagnostics'
import { replySpeech } from './dialogueResult'
import { reportNpcRequestStatus } from './requestStatus'
import { clearNpcActiveTask, type NpcAiActorState } from './runtimeState'
import type { NpcReplyProblem } from './turnInformation'
import type { NpcAiReply } from './types'

type Report = Extract<AgentDecision, { type: 'report_city_threat' }>

const unavailable = {
    busy: 'Стража занята предыдущим сообщением.',
    duplicate: 'По этому ориентиру уже недавно передали предупреждение.',
    unavailable: 'Сейчас нет доступного стражника.',
}

function problem(detail: string): NpcReplyProblem {
    return {
        code: 'command_unavailable',
        reason: { code: 'city_report', detail },
    }
}

/** The model interprets what was said. The simulation owns the contact and the destination. */
function reportContact(
    room: GameRoom,
    actor: GameCharacter,
    event: NpcHeardSpeech,
    now: number
) {
    const reporter = room.getCharacter(event.senderId)
    if (
        actor.soul.controlSource === 'human' ||
        reporter?.controllerKind !== 'network_player' ||
        event.system === true ||
        event.nearby === 'broadcast' ||
        event.ambiguous === true ||
        event.conversationId === undefined ||
        event.locationId !== actor.locationId ||
        !room.social.npcSpeech.turns.available(actor, event, now)
    ) {
        return undefined
    }
    return canConverseWithNpc(
        reporter,
        actor,
        room.navigationFor(actor),
        now,
        event.channel === 'say' ? PUBLIC_SPEECH_RADIUS : 48
    )
        ? reporter
        : undefined
}

function reportBuilding(
    room: GameRoom,
    actor: GameCharacter,
    decision: Report
) {
    if (
        room.adventureForWorkers().cities.definition(actor.locationId)
            ?.issuerId !== actor.id
    ) {
        return undefined
    }
    return room
        .navigationFor(actor)
        .grid.buildings?.find(({ id }) => id === decision.buildingId)
}

function isStandaloneReport(reply: NpcAiReply): boolean {
    return (
        (reply.taskAcceptance ?? 'none') === 'none' &&
        reply.companionOrder == null &&
        replySpeech(reply) !== null &&
        reply.done
    )
}

export function cityReportProblem(
    room: GameRoom,
    state: NpcAiActorState,
    actor: GameCharacter,
    reply: NpcAiReply,
    decision: Report,
    now: number
): NpcReplyProblem | undefined {
    if (
        state.config.role !== 'city_coordinator' ||
        state.dialogue === undefined ||
        reportContact(room, actor, state.dialogue, now) === undefined ||
        state.task?.requesterId != null ||
        room.social.exchanges.isBusy(actor.id)
    ) {
        return problem(
            'Только хранительница города может передать предупреждение текущего собеседника.'
        )
    }
    if (!isStandaloneReport(reply)) {
        return problem(
            'Ответь собеседнику своими словами, taskAcceptance:none, done:true. Предупреждение ещё не доставлено.'
        )
    }
    const building = reportBuilding(room, actor, decision)
    if (building === undefined) {
        return problem(
            'Нужен существующий ориентир в этом городе. Уточни место у собеседника.'
        )
    }
    const result = room.social.citySafety.guard.checkReport(
        actor,
        building,
        now
    )
    return typeof result === 'string' ? problem(unavailable[result]) : undefined
}

export function beginCityReport(
    room: GameRoom,
    diagnostics: NpcAiDiagnostics,
    state: NpcAiActorState,
    event: NpcHeardSpeech,
    actor: GameCharacter,
    decision: Report,
    now: number
): boolean {
    const reporter = reportContact(room, actor, event, now)
    const building = reportBuilding(room, actor, decision)
    if (reporter === undefined || building === undefined) {
        return false
    }
    const death = reporter.deathSequence
    const receipt = {
        actorId: actor.id,
        taskId: event.id,
        request: event.text,
        action: decision,
        receiptId: 'city-report:' + event.id,
    }
    const result = room.social.citySafety.guard.start(
        actor,
        building,
        decision.place === 'inside' ? building.interior : building.entry,
        now,
        (delivered) => {
            const at = room.gameplayNow()
            diagnostics.record({
                ...receipt,
                category: delivered ? 'action_completed' : 'action_failed',
                at,
            })
            if (
                room.getCharacter(reporter.id) !== reporter ||
                reporter.deathSequence !== death
            ) {
                return
            }
            const reason =
                room.localeFor(reporter.id) === 'ru'
                    ? delivered
                        ? 'Стража получила предупреждение.'
                        : 'Предупреждение не доставлено страже.'
                    : delivered
                      ? 'The guard received the warning.'
                      : 'The warning did not reach the guard.'
            reportNpcRequestStatus(
                room,
                diagnostics,
                state,
                delivered ? 'completed' : 'failed',
                at,
                reason,
                event
            )
        }
    )
    if (result !== 'scheduled') {
        return false
    }
    clearNpcActiveTask(state)
    diagnostics.record({ ...receipt, category: 'action_started', at: now })
    return true
}
