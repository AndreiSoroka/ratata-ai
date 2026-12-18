import type { NpcAiActorState } from './runtimeState'
import { NpcReplyRejected } from './taskConsent'
import type { NpcAiContext } from './types'

type Message = NonNullable<NpcAiActorState['dialogue']>
interface Retry {
    mind: NpcAiActorState['mind']
    revision: number
    finalStep?: Partial<NpcAiContext>
    queued: boolean
}

// The scheduler reuses the same event object. Replaced or cancelled messages
// cannot inherit a pending retry, a private answer or a persuasion roll.
const failures = new WeakMap<Message, Retry>()

export function rememberFailedStep(
    state: NpcAiActorState,
    event: Message,
    sourceId: string,
    input: NpcAiContext
): void {
    if (state.dialogue !== event || failures.has(event)) {
        return
    }
    const calls = state.modelCallsByInput.get(sourceId)
    if (calls === undefined || calls === 0) {
        return
    }
    // A failed physical call has already spent rolling quota. It did not
    // produce a logical decision and may be repeated exactly once.
    state.modelCallsByInput.set(sourceId, calls - 1)
    failures.set(event, {
        mind: state.mind,
        revision: state.mind.retirementRevision,
        queued: false,
        ...(calls === 2 ? { finalStep: failedStepDetails(input) } : {}),
    })
}

export function queueFailedStep(event: Message): boolean {
    const failure = failures.get(event)
    if (failure === undefined || failure.queued) {
        return false
    }
    failure.queued = true
    return true
}

export function retryFinalStep(
    state: NpcAiActorState
): Partial<NpcAiContext> | undefined {
    const retry =
        state.dialogue === undefined ? undefined : failures.get(state.dialogue)
    if (retry?.queued !== true) {
        return undefined
    }
    if (
        retry.mind !== state.mind ||
        retry.revision !== state.mind.retirementRevision
    ) {
        throw new NpcReplyRejected('memory_changed')
    }
    return retry.finalStep
}

export function reserveInputCall(
    state: NpcAiActorState,
    sourceId: string
): void {
    const calls = state.modelCallsByInput.get(sourceId) ?? 0
    if (calls >= 2) {
        throw new Error('Per-input model call budget exhausted')
    }
    state.modelCallsByInput.set(sourceId, calls + 1)
    if (state.modelCallsByInput.size > 256) {
        const oldest = state.modelCallsByInput.keys().next().value
        if (oldest !== undefined) {
            state.modelCallsByInput.delete(oldest)
        }
    }
}

export function inputSource(
    state: NpcAiActorState,
    context: NpcAiContext
): string {
    return (
        state.dialogue?.id ??
        context.events.at(-1)?.id ??
        state.task?.id ??
        state.mind.conversationId
    )
}

function failedStepDetails(input: NpcAiContext): Partial<NpcAiContext> {
    const details: Partial<NpcAiContext> = {}
    if (input.knowledge !== undefined) {
        details.knowledge = input.knowledge
    }
    if (input.cityStatus !== undefined) {
        details.cityStatus = input.cityStatus
    }
    if (input.personalQuests !== undefined) {
        details.personalQuests = true
    }
    if (input.informationResults !== undefined) {
        details.informationResults = input.informationResults
    }
    if (input.replyCorrection !== undefined) {
        details.replyCorrection = input.replyCorrection
    }
    if (
        input.savvaPersuasion !== undefined &&
        input.savvaPersuasion.stage !== 'available'
    ) {
        details.savvaPersuasion = input.savvaPersuasion
    }
    return details
}
