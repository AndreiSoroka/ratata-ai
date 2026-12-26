import type { BrowserNetworkReport } from '@my-game-ratata/contracts'

import type { ParseResult } from './messages'
import { type RoomSocket, send } from './roomMessaging'

const minReplyIntervalMs = 500
const lastReplyTimes = new WeakMap<RoomSocket, number>()

export function parseProbe(
    type: 'connection_ping' | 'motion_ping',
    record: Record<string, unknown>
): ParseResult {
    const id = record['id']
    if (type === 'connection_ping') {
        return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0
            ? { message: { type, id } }
            : { error: 'Invalid connection probe id' }
    }
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
        return { error: 'Invalid motion probe id' }
    }
    const diagnostics = parseReport(record['diagnostics'])
    return {
        message: {
            type: 'motion_ping',
            id,
            ...(diagnostics === undefined ? {} : { diagnostics }),
        },
    }
}

const numericFields = [
    'durationMs',
    'replies',
    'rttAvgMs',
    'rttMaxMs',
    'jitterMaxMs',
    'unanswered',
    'snapshots',
    'gapAvgMs',
    'gapMaxMs',
    'fps',
    'frameMaxMs',
    'longFrames',
] as const

const optionalFields = [
    'inputConfirmedMaxMs',
    'inputDrawnMaxMs',
    'stopReplyMaxMs',
    'stopCorrectionMaxPx',
] as const

const reportFields = [...numericFields, ...optionalFields] as const

/** Ignore malformed reports without breaking a valid movement probe. */
function parseReport(input: unknown): BrowserNetworkReport | undefined {
    if (input === null || typeof input !== 'object') {
        return
    }
    const record = input as Record<string, unknown>
    const hidden = record['hidden']
    const mapLoading = record['mapLoading']
    if (typeof hidden !== 'boolean' || typeof mapLoading !== 'boolean') {
        return
    }
    const metrics = {} as Record<(typeof reportFields)[number], number>
    for (const key of reportFields) {
        const n = record[key]
        if (n === undefined && optionalFields.some((field) => field === key)) {
            continue
        }
        if (
            typeof n !== 'number' ||
            !Number.isFinite(n) ||
            n < 0 ||
            n > 86_400_000
        ) {
            return
        }
        metrics[key] = n
    }
    return { ...metrics, hidden, mapLoading }
}

export function replyToMotionPing(
    socket: RoomSocket,
    id: number,
    serverReceivedAt: number,
    wallTime: number
): void {
    const transport: Partial<RoomSocket> = socket
    const lastReplyAt = lastReplyTimes.get(socket) ?? -Infinity
    if (
        wallTime - lastReplyAt < minReplyIntervalMs ||
        (transport.getBufferedAmount?.() ?? 0) > 0
    ) {
        return
    }
    lastReplyTimes.set(socket, wallTime)
    send(socket, { type: 'motion_pong', id, serverReceivedAt })
}
