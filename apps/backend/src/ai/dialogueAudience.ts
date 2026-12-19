import type { DeepMemoryResult, MemoryMessage } from './characterMemory'
import { memoryConversationMessage } from './characterMemoryPeople'
import type { NpcAiActorState } from './runtimeState'

/** The current recipient, not the last whisper selected in the actor's UI. */
export function privatePartner(state: NpcAiActorState): string | undefined {
    const { dialogue, task } = state
    if (dialogue !== undefined) {
        return dialogue.channel === 'whisper' &&
            dialogue.nearby !== 'broadcast' &&
            dialogue.ambiguous !== true
            ? dialogue.senderId
            : undefined
    }
    return task?.requesterId != null &&
        task.audienceKey === `whisper:${task.requesterId}`
        ? task.requesterId
        : undefined
}

export function audienceFilter(state: NpcAiActorState) {
    const partner = privatePartner(state)
    const owner = state.mind.ownerId
    return (entry: MemoryMessage): boolean =>
        entry.channel === 'say' ||
        (partner !== undefined &&
            memoryConversationMessage(entry, owner, partner))
}

export function audienceConversation(
    state: NpcAiActorState,
    personId: string | undefined,
    query: string
) {
    const context = state.mind.context(personId, query)
    const allowed = audienceFilter(state)
    context.recent = context.recent.filter(allowed)
    context.relevant = context.relevant.filter(allowed)
    // A summary may combine several channels, including already compacted entries.
    const person = context.person
    if (person !== null && person.id !== privatePartner(state)) {
        person.summary = ''
        person.sourceMessageIds = []
        if (
            !context.recent.some((m) => m.id === person.lastStatement?.sourceId)
        ) {
            delete person.lastStatement
        }
    }
    return context
}

export function audienceMemory(
    state: NpcAiActorState,
    result: DeepMemoryResult
): DeepMemoryResult {
    if (result.status !== 'found') {
        return result
    }
    const projected = {
        ...result,
        messages: result.messages?.filter(audienceFilter(state)) ?? [],
    }
    if (result.personId !== privatePartner(state)) {
        delete projected.contracts
        delete projected.summary
        delete projected.sourceMessageIds
    }
    return projected
}
