import {
    CARTOGRAPHY_SUPPLY_IDS,
    type CartographyCommand,
} from '@my-game-ratata/contracts'

import type { ParseResult } from './messages'

export function parseCartographyCommand(
    record: Record<string, unknown>
): ParseResult {
    const message = parseField(record) ?? parseNestor(record)
    return message === undefined
        ? { error: 'Invalid cartography command' }
        : { message }
}

function id(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 160
    )
}

function amount(value: unknown): value is number {
    return (
        typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    )
}

const type = 'cartography' as const

function parseField(
    record: Record<string, unknown>
): CartographyCommand | undefined {
    const { action, mapId, pointId } = record
    if (action === 'merge') {
        return parseMerge(record['mapIds'])
    }
    if (action === 'quote' || action === 'copy') {
        return id(mapId) ? { type, action, mapId } : undefined
    }
    if (mapId !== undefined && !id(mapId)) {
        return undefined
    }
    const target = mapId === undefined ? {} : { mapId }
    if (action === 'sketch') {
        return { type, action, ...target }
    }
    return action === 'survey' && id(pointId)
        ? { type, action, pointId, ...target }
        : undefined
}

function parseMerge(mapIds: unknown): CartographyCommand | undefined {
    return Array.isArray(mapIds) &&
        mapIds.length >= 2 &&
        mapIds.length <= 50 &&
        mapIds.every(id) &&
        new Set(mapIds).size === mapIds.length
        ? { type, action: 'merge', mapIds }
        : undefined
}

function parseNestor(
    record: Record<string, unknown>
): CartographyCommand | undefined {
    const { action, requestId, expectedTotal } = record
    if (action === 'open' || action === 'close' || action === 'learn') {
        return { type, action }
    }
    if (!id(requestId) || !amount(expectedTotal)) {
        return undefined
    }
    return parseTrade(action, { type, requestId, expectedTotal }, record)
}

function parseTrade(
    action: unknown,
    transaction: {
        type: 'cartography'
        requestId: string
        expectedTotal: number
    },
    record: Record<string, unknown>
): CartographyCommand | undefined {
    const { mapId, revision, key, orderId } = record
    switch (action) {
        case 'sell':
            return id(mapId) && id(revision)
                ? { ...transaction, action, mapId, revision }
                : undefined
        case 'order':
            return id(key) ? { ...transaction, action, key } : undefined
        case 'claim':
            return id(orderId) ? { ...transaction, action, orderId } : undefined
        case 'buy_supply': {
            const itemId = CARTOGRAPHY_SUPPLY_IDS.find(
                (item) => item === record['itemId']
            )
            const quantity = record['quantity']
            return itemId !== undefined && validQuantity(quantity)
                ? { ...transaction, action, itemId, quantity }
                : undefined
        }
        default:
            return undefined
    }
}

function validQuantity(quantity: unknown): quantity is number {
    return amount(quantity) && quantity > 0 && quantity <= 100
}
