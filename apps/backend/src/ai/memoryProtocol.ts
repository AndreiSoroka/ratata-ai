import type { PersonMemoryUpdate } from './characterMemory'
import type { NpcAiReply, NpcInformationRequest, NpcQuestIntent } from './types'

function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function id(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 150
}
function sourceIds(value: unknown): value is string[] {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length <= 40 &&
        value.every(id)
    )
}
function personUpdate(value: unknown): PersonMemoryUpdate {
    if (
        !record(value) ||
        Object.keys(value).length !== 4 ||
        !id(value['personId']) ||
        !id(value['throughMessageId']) ||
        typeof value['text'] !== 'string' ||
        value['text'].length > 2000 ||
        !sourceIds(value['sourceMessageIds'])
    ) {
        throw new Error('Invalid person memory update')
    }
    return {
        personId: value['personId'],
        throughMessageId: value['throughMessageId'],
        text: value['text'],
        sourceMessageIds: value['sourceMessageIds'],
    }
}
export function parseInformation(
    input: Record<string, unknown>
): Pick<NpcAiReply, 'informationRequest' | 'personMemoryUpdate'> {
    const result: Pick<
        NpcAiReply,
        'informationRequest' | 'personMemoryUpdate'
    > = {}
    const request = input['informationRequest']
    if (request != null) {
        result.informationRequest = informationRequest(request)
    }
    if (input['personMemoryUpdate'] != null) {
        result.personMemoryUpdate = personUpdate(input['personMemoryUpdate'])
    }
    return result
}

function isSimpleLookup(
    value: unknown
): value is 'savva_persuasion' | 'city_status' | 'personal_quests' {
    return (
        value === 'savva_persuasion' ||
        value === 'city_status' ||
        value === 'personal_quests'
    )
}

function isQuestIntent(value: unknown): value is NpcQuestIntent {
    return value === 'progress' || value === 'turn_in' || value === 'offer'
}

function validSearch(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length <= 300 &&
        value.trim().length > 0
    )
}

function informationRequest(value: unknown): NpcInformationRequest {
    if (!record(value)) {
        throw new Error('Invalid information request')
    }
    if (isSimpleLookup(value['type']) && Object.keys(value).length === 1) {
        return { type: value['type'] }
    }
    if (Object.keys(value).length !== 2) {
        throw new Error('Invalid information request')
    }
    if (value['type'] === 'personal_quests' && isQuestIntent(value['intent'])) {
        return { type: 'personal_quests', intent: value['intent'] }
    }
    if (value['type'] === 'deep_memory' && id(value['personId'])) {
        return { type: 'deep_memory', personId: value['personId'] }
    }
    if (value['type'] === 'knowledge_search' && validSearch(value['query'])) {
        return { type: 'knowledge_search', query: value['query'].trim() }
    }
    throw new Error('Invalid information request')
}
