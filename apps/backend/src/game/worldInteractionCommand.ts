import { DOOR_ACTIONS } from '@my-game-ratata/contracts'

import type { ParseResult } from './messages'

function validId(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 100
    )
}

export function parseWorldInteraction(
    record: Record<string, unknown>
): ParseResult {
    const { objectId, doorAction: action, requestId } = record
    if (!validId(objectId)) {
        return { error: 'Invalid world interaction target.' }
    }
    const doorAction = DOOR_ACTIONS.find((candidate) => candidate === action)
    if (
        (action !== undefined && doorAction === undefined) ||
        ((doorAction === 'copy_key' || doorAction === 'change_lock') &&
            !validId(requestId))
    ) {
        return { error: 'Invalid door action.' }
    }
    return {
        message: {
            type: 'world_interact',
            objectId,
            ...(doorAction === undefined ? {} : { doorAction }),
            ...(validId(requestId) ? { requestId } : {}),
        },
    }
}
