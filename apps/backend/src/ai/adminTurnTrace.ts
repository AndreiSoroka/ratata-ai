import type {
    AdminModelSettings,
    AdminPrompt,
    AdminTurnAttempt,
    AdminTurnDetail,
    AdminTurnStatus,
} from '@my-game-ratata/contracts'

import type { NpcAiTelemetry } from './npcCliProvider'
import { publicModelSettings } from './npcPrompts'
import type { NpcAiModelSettings } from './types'

type Change = (turn: AdminTurnDetail) => void
type Modify = (change: Change) => void
type UpdateAttempt = (change: (attempt: AdminTurnAttempt) => void) => void

// A fresh, bounded input object identifies exactly one call. No debug fields
// enter the provider JSON and no unscoped probes are eligible for observation.
const calls = new WeakMap<object, UpdateAttempt>()

export function observeCliInvocation(
    input: object,
    settings: AdminModelSettings,
    prompt: AdminPrompt,
    wireInput = input
) {
    const update = calls.get(input)
    if (update === undefined) {
        return undefined
    }
    update((attempt) => {
        attempt.settings = settings
        attempt.prompt = prompt
        attempt.input = snapshot(wireInput)
        attempt.sent = false
    })
    return {
        sent: () =>
            update((attempt) => {
                attempt.sent = true
            }),
        finish: (telemetry: NpcAiTelemetry) =>
            update((attempt) => {
                attempt.durationMs = telemetry.durationMs
                attempt.usage =
                    telemetry.usage === undefined
                        ? null
                        : { ...telemetry.usage }
            }),
    }
}

/** Snapshot just serializable game data, without retaining simulation objects. */
function snapshot(value: object): Record<string, unknown> {
    return JSON.parse(JSON.stringify(value)) as Record<string, unknown>
}

function attemptKind(input: object): AdminTurnAttempt['kind'] {
    if ('replyCorrection' in input) {
        return 'correction'
    }
    if ('cityStatus' in input) {
        return 'city_status'
    }
    if ('personalQuests' in input) {
        return 'personal_quests'
    }
    if ('knowledge' in input) {
        return 'knowledge_search'
    }
    if ('informationResults' in input) {
        return 'deep_memory'
    }
    if (
        'savvaPersuasion' in input &&
        (input.savvaPersuasion as { stage: string } | undefined)?.stage ===
            'resolved'
    ) {
        return 'savva_persuasion'
    }
    return 'initial'
}

// Never include exception messages from third-party code or malformed CLI output.
function failureCode(error: unknown): string {
    const message = error instanceof Error ? error.message : ''
    if (message === 'NPC AI CLI timed out') {
        return 'timeout'
    }
    if (message.includes('authentication is unavailable')) {
        return 'authentication_unavailable'
    }
    if (message.includes('usage limit reached')) {
        return 'usage_limit'
    }
    if (message.includes('model is unavailable')) {
        return 'model_unavailable'
    }
    if (message.includes('exceeds the input limit')) {
        return 'input_limit'
    }
    if (message.includes('output exceeds')) {
        return 'output_limit'
    }
    if (message.includes('call budget exhausted')) {
        return 'call_budget'
    }
    if (message === 'Knowledge search is unavailable') {
        return 'search_unavailable'
    }
    if (message.startsWith('Invalid ') || error instanceof SyntaxError) {
        return 'invalid_reply'
    }
    return 'provider_error'
}

export class NpcTurnTrace {
    public constructor(private readonly modify: Modify) {}

    public event(
        category: string,
        status?: AdminTurnStatus,
        reason: string | null = null,
        receiptId: string | null = null,
        action: string | null = null,
        taskId: string | null = null
    ): void {
        this.modify((turn) => {
            if (category === 'request_status' && reason === 'accepted') {
                turn.taskId = taskId
            }
            // A generic request failure must not erase an explicit action rejection.
            if (
                status !== undefined &&
                (category !== 'request_status' || turn.status === 'accepted')
            ) {
                turn.status = status
            }
            turn.events.push({
                at: Date.now(),
                category,
                reason,
                receiptId,
                action,
            })
        })
    }

    public close(
        status: 'cancelled' | 'timeout' | 'rejected' | 'failed',
        reason?: string
    ): void {
        this.modify((turn) => {
            if (turn.status !== 'running') {
                return
            }
            turn.status = status
            const last = turn.attempts.at(-1)
            if (last?.status === 'running') {
                last.status = status === 'rejected' ? 'failed' : status
                last.error = reason ?? status
                last.durationMs ??= Math.max(0, Date.now() - last.startedAt)
            }
            turn.events.push({
                at: Date.now(),
                category: status,
                reason: reason ?? last?.error ?? null,
                receiptId: null,
                action: null,
            })
        })
    }

    public fail(error: unknown): void {
        const reason = failureCode(error)
        this.close(reason === 'timeout' ? 'timeout' : 'failed', reason)
    }

    public begin(input: object, settings: NpcAiModelSettings): UpdateAttempt {
        let number = 0
        this.modify((turn) => {
            number = ++turn.attemptCount
            const model = publicModelSettings('custom', settings)
            turn.model = model.model
            turn.provider = model.provider
            turn.attempts.push({
                number,
                kind: attemptKind(input),
                settings: model,
                prompt: null,
                input: snapshot(input),
                sent: true,
                reply: null,
                error: null,
                startedAt: Date.now(),
                durationMs: null,
                usage: null,
                status: 'running',
            })
        })
        const update: UpdateAttempt = (change) =>
            this.modify((turn) => {
                const attempt = turn.attempts[number - 1]
                if (attempt?.status !== 'running') {
                    return
                }
                change(attempt)
                turn.provider = attempt.settings.provider
                turn.model = attempt.settings.model
            })
        calls.set(input, update)
        return update
    }
}

export function traceNpcCall<Reply extends object | undefined>(
    trace: NpcTurnTrace | undefined,
    input: object,
    settings: NpcAiModelSettings,
    invoke: () => Promise<Reply>
): Promise<Reply> {
    if (trace === undefined) {
        return invoke()
    }
    const update = trace.begin(input, settings)
    let response: Promise<Reply>
    try {
        response = invoke()
    } catch (error) {
        update((attempt) => {
            attempt.sent = false
        })
        throw error
    }
    return response.then(
        (reply) => {
            update((attempt) => {
                attempt.reply = reply === undefined ? null : snapshot(reply)
                attempt.status = 'completed'
                attempt.durationMs ??= Math.max(
                    0,
                    Date.now() - attempt.startedAt
                )
            })
            return reply
        },
        (error: unknown) => {
            update((attempt) => {
                attempt.error = failureCode(error)
                attempt.status =
                    attempt.error === 'timeout' ? 'timeout' : 'failed'
                attempt.durationMs ??= Math.max(
                    0,
                    Date.now() - attempt.startedAt
                )
            })
            throw error
        }
    )
}
