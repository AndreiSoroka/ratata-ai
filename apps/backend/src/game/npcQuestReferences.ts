import type {
    NpcQuestDecision,
    QuestOfferReplacement,
} from '@my-game-ratata/contracts'

export function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}
export function id(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 150
}
export function integer(value: unknown, min: number, max: number): boolean {
    return (
        Number.isSafeInteger(value) &&
        Number(value) >= min &&
        Number(value) <= max
    )
}

export function parseBoardOffer(
    value: Record<string, unknown>,
    targetId: string
): NpcQuestDecision | undefined {
    const replaceOffer = parseReplacement(value['replaceOffer'])
    if (
        !id(value['orderId']) ||
        !integer(value['revision'], 1, Number.MAX_SAFE_INTEGER) ||
        replaceOffer === null ||
        Object.keys(value).some(
            (key) =>
                ![
                    'type',
                    'targetId',
                    'orderId',
                    'revision',
                    'replaceOffer',
                ].includes(key)
        )
    ) {
        return undefined
    }
    return {
        type: 'quest_board_offer',
        targetId,
        orderId: value['orderId'],
        revision: Number(value['revision']),
        ...(replaceOffer === undefined ? {} : { replaceOffer }),
    }
}

export function parseClarification(
    value: Record<string, unknown>,
    targetId: string
): NpcQuestDecision | undefined {
    const entries = value['choices']
    if (
        !Array.isArray(entries) ||
        entries.length < 1 ||
        entries.length > 10 ||
        Object.keys(value).some(
            (key) => !['type', 'targetId', 'choices'].includes(key)
        )
    ) {
        return undefined
    }
    const choices: Array<{ id: string; revision: number }> = []
    for (const entry of entries as unknown[]) {
        if (
            !record(entry) ||
            !id(entry['id']) ||
            !integer(entry['revision'], 1, Number.MAX_SAFE_INTEGER) ||
            Object.keys(entry).length !== 2 ||
            choices.some((item) => item.id === entry['id'])
        ) {
            return undefined
        }
        choices.push({ id: entry['id'], revision: Number(entry['revision']) })
    }
    return { type: 'quest_clarify', targetId, choices }
}

export function parseReplacement(
    value: unknown
): QuestOfferReplacement | null | undefined {
    if (value === undefined) {
        return undefined
    }
    if (
        !record(value) ||
        Object.keys(value).some(
            (key) => !['offerId', 'revision'].includes(key)
        ) ||
        !id(value['offerId']) ||
        !integer(value['revision'], 1, Number.MAX_SAFE_INTEGER)
    ) {
        return null
    }
    return {
        offerId: value['offerId'],
        revision: Number(value['revision']),
    }
}
