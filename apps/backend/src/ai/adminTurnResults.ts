import type { AdminTurnStatus } from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import type { NpcTurnTrace } from './adminTurnTrace'
import type { NpcAiDiagnosticRecord, NpcAiDiagnostics } from './diagnostics'
import type { NpcAiActorState } from './runtimeState'

interface Pending {
    trace: NpcTurnTrace
    id: string | null
    action: string
}

const pending = new WeakMap<NpcAiActorState, Pending>()
const speaking = new WeakMap<GameCharacter, NpcTurnTrace>()

export function recordAdminSpeech(
    actor: GameCharacter,
    delivered: boolean
): void {
    speaking
        .get(actor)
        ?.event(
            delivered ? 'speech_delivered' : 'speech_undelivered',
            undefined,
            null,
            null,
            'speak'
        )
}

export function resolveAdminAction(
    state: NpcAiActorState,
    status: 'completed' | 'failed' | 'cancelled',
    reason: string,
    id?: string
): void {
    const entry = pending.get(state)
    if (entry === undefined || (id !== undefined && entry.id !== id)) {
        return
    }
    pending.delete(state)
    entry.trace.event(
        'action_' + status,
        status,
        reason,
        entry.id,
        entry.action
    )
}

function operation(state: NpcAiActorState) {
    return state.guide ?? state.attack ?? state.pending ?? state.cartTask
}

function recordOperation(
    trace: NpcTurnTrace | undefined,
    state: NpcAiActorState,
    before: object | undefined,
    reported: boolean
): void {
    const current = operation(state)
    if (current === before) {
        return
    }
    resolveAdminAction(state, 'cancelled', 'operation_replaced')
    if (current === undefined || trace === undefined) {
        return
    }
    const id = 'id' in current ? current.id : null
    const action = 'decision' in current ? current.decision.type : 'tow_cart'
    pending.set(state, { trace, id, action })
    if (!reported) {
        trace.event('action_started', 'started', null, id, action)
    }
}

function resultStatus(
    record: NpcAiDiagnosticRecord
): AdminTurnStatus | undefined {
    switch (record.category) {
        case 'action_rejected':
            return 'rejected'
        case 'action_completed':
            return 'completed'
        case 'action_started':
            return 'started'
        case 'action_failed':
            return 'failed'
        case 'request_status': {
            const status = record.reason?.split(':', 1)[0]
            if (status === 'undelivered' || status === 'failed') {
                return 'failed'
            }
            if (status === 'declined') {
                return 'rejected'
            }
            return undefined
        }
        default:
            return undefined
    }
}

/** Observe only this synchronous simulation commit. Delayed outcomes use their own receipt. */
export function commitAdminTurn(
    trace: NpcTurnTrace | undefined,
    state: NpcAiActorState,
    actor: GameCharacter,
    diagnostics: NpcAiDiagnostics,
    apply: () => void
): void {
    const before = operation(state)
    if (trace === undefined) {
        apply()
        if (pending.has(state)) {
            recordOperation(undefined, state, before, false)
        }
        return
    }
    let reported = false
    trace.event('reply_accepted', 'accepted')
    speaking.set(actor, trace)
    try {
        diagnostics.observeCommit((record) => {
            if (record.actorId !== actor.id) {
                return
            }
            if (record.category === 'action_started') {
                reported = true
            }
            trace.event(
                record.category,
                resultStatus(record),
                record.reason,
                record.receiptId,
                record.action?.type,
                record.taskId
            )
        }, apply)
    } finally {
        speaking.delete(actor)
    }
    recordOperation(trace, state, before, reported)
}

const advice = new WeakMap<object, NpcTurnTrace>()

export function observeNpcAdvice(
    offer: object,
    trace: NpcTurnTrace | undefined
): void {
    if (trace !== undefined) {
        trace.event('advice_queued')
        advice.set(offer, trace)
    }
}

export function resolveNpcAdvice(
    offer: object | undefined,
    status: 'accepted' | 'rejected' | 'cancelled',
    reason?: string
): void {
    if (offer === undefined) {
        return
    }
    advice.get(offer)?.event('advice_' + status, status, reason)
    advice.delete(offer)
}
