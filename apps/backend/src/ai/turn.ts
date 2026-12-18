import { traceNpcCall } from './adminTurnTrace'
import {
    inputSource,
    rememberFailedStep,
    reserveInputCall,
} from './dialogueRetry'
import type { NpcAiActorState } from './runtimeState'
import { NpcReplyRejected } from './taskConsent'
import {
    correctReply,
    resolveTurnInformation,
    type TurnInformation,
} from './turnInformation'
import type { NpcAiContext, NpcAiProvider, NpcAiReply } from './types'

function boundedNpcContext(context: NpcAiContext): NpcAiContext {
    const bounded = structuredClone(context)
    if (bounded.conversation !== undefined) {
        trimContext(bounded, bounded.conversation.recent, true)
        trimContext(bounded, bounded.conversation.relevant)
    }
    if (bounded.knowledge !== undefined) {
        trimContext(bounded, bounded.knowledge.memories)
        trimContext(bounded, bounded.knowledge.entries)
    }
    if (bounded.informationResults !== undefined) {
        trimContext(bounded, bounded.informationResults.messages ?? [])
    }
    if (bounded.nearbyReplies !== undefined) {
        trimContext(bounded, bounded.nearbyReplies)
    }
    return bounded
}

function trimContext(
    context: NpcAiContext,
    items: unknown[],
    oldest = false
): void {
    while (
        Buffer.byteLength(JSON.stringify(context)) > 62 * 1024 &&
        items.length > 0
    ) {
        if (oldest) {
            items.shift()
        } else {
            items.pop()
        }
    }
}

/** One lookup may augment the original turn; neither lookup nor provider can execute game actions. */
export async function invokeNpcAiTurn(
    state: NpcAiActorState,
    context: NpcAiContext,
    provider: NpcAiProvider,
    current: () => boolean,
    information: TurnInformation = {},
    wallNow = Date.now
): Promise<void> {
    const generation = state.generation
    const memory = state.mind
    const retirementRevision = memory.retirementRevision
    const sourceId = inputSource(state, context)
    const events = state.dialogue === undefined ? state.events.splice(0) : []
    const controller = new AbortController()
    state.controller = controller
    const { aborted, dispose } = turnCancellation(
        controller,
        information.trace,
        turnTimeout(state, context, wallNow())
    )
    const decide = turnDecider(
        state,
        sourceId,
        provider,
        controller.signal,
        aborted,
        information.trace
    )
    const turnInformation: TurnInformation = {
        ...information,
        reserveCall: () =>
            (state.modelCallsByInput.get(sourceId) ?? 0) < 2 &&
            information.reserveCall?.() === true,
    }
    try {
        const reply = await resolveTurnInformation(
            state,
            context,
            turnInformation,
            decide,
            aborted
        )
        if (
            state.mind !== memory ||
            memory.retirementRevision !== retirementRevision
        ) {
            throw new NpcReplyRejected('memory_changed')
        }
        if (
            await commitTurnReply(
                context,
                reply,
                turnInformation,
                decide,
                aborted
            )
        ) {
            return
        }
        storeReply(state, reply, controller.signal, generation, current)
    } catch (error) {
        const valid = current() && state.generation === generation
        recordFailure(information.trace, error, valid)
        if (valid) {
            state.ready = failedTurn(error, events)
        }
    } finally {
        dispose()
        if (state.controller === controller) {
            state.controller = undefined
            state.finalizing = undefined
            state.pendingPersuasion = undefined
        }
    }
}

function turnCancellation(
    controller: AbortController,
    trace: TurnInformation['trace'],
    timeoutMs: number
) {
    const timeout = setTimeout(() => {
        trace?.close('timeout')
        controller.abort()
    }, timeoutMs)
    let onAbort: (() => void) | undefined
    const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = () => {
            trace?.close('cancelled')
            reject(new Error('Model turn cancelled or timed out'))
        }
        controller.signal.addEventListener('abort', onAbort, { once: true })
    })
    return {
        aborted,
        dispose: () => {
            clearTimeout(timeout)
            if (onAbort !== undefined) {
                controller.signal.removeEventListener('abort', onAbort)
            }
        },
    }
}

function recordFailure(
    trace: TurnInformation['trace'],
    error: unknown,
    valid: boolean
): void {
    if (!valid) {
        trace?.close('cancelled')
    } else if (error instanceof NpcReplyRejected) {
        trace?.close('rejected', error.code)
    } else {
        trace?.fail(error)
    }
}

function turnTimeout(
    state: NpcAiActorState,
    context: NpcAiContext,
    wallNow: number
): number {
    const remaining = (state.dialogue?.replyDeadline ?? Infinity) - wallNow
    const calls = context.savvaPersuasion?.stage === 'available' ? 2 : 1
    const modelTimeout = state.config.settings.timeoutMs * calls
    return Math.max(0, Math.min(modelTimeout, remaining))
}

function failedTurn(
    error: unknown,
    events: Array<import('./types').NpcAiEvent>
): NonNullable<NpcAiActorState['ready']> {
    return error instanceof NpcReplyRejected
        ? { invalidReply: error.code }
        : {
              error:
                  error instanceof Error
                      ? error.message
                      : 'Model invocation failed',
              events,
          }
}

function turnDecider(
    state: NpcAiActorState,
    sourceId: string,
    provider: NpcAiProvider,
    signal: AbortSignal,
    aborted: Promise<never>,
    trace: TurnInformation['trace']
) {
    return async (input: NpcAiContext) => {
        signal.throwIfAborted()
        reserveInputCall(state, sourceId)
        const settings = state.config.settings
        const kind = provider.modelInfo?.(input.actorId, settings)?.provider
        const context =
            kind === 'codex' || kind === 'claude'
                ? input
                : boundedNpcContext(input)
        const event = state.dialogue
        try {
            return await Promise.race([
                traceNpcCall(trace, context, settings, () =>
                    provider.decide(context, settings, signal)
                ),
                aborted,
            ])
        } catch (error) {
            if (event !== undefined && !(error instanceof NpcReplyRejected)) {
                rememberFailedStep(state, event, sourceId, input)
            }
            throw error
        }
    }
}

async function commitTurnReply(
    context: NpcAiContext,
    reply: NpcAiReply,
    information: TurnInformation,
    decide: (context: NpcAiContext) => Promise<NpcAiReply>,
    aborted: Promise<never>
): Promise<boolean> {
    if (information.commitReply === undefined) {
        return false
    }
    let problem = await Promise.race([information.commitReply(reply), aborted])
    if (problem !== undefined) {
        const corrected = await correctReply(
            context,
            reply,
            information,
            decide,
            problem
        )
        problem = await Promise.race([
            information.commitReply(corrected),
            aborted,
        ])
        if (problem !== undefined) {
            throw new NpcReplyRejected(problem.code)
        }
    }
    return true
}

function storeReply(
    state: NpcAiActorState,
    reply: NpcAiReply,
    signal: AbortSignal,
    generation: number,
    current: () => boolean
): void {
    if (current() && state.generation === generation && !signal.aborted) {
        state.ready = { reply }
    }
}
