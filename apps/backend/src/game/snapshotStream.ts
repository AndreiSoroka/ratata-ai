import {
    diffSnapshots,
    type SnapshotDeltaServerMessage,
    SnapshotPatchError,
    type WorldInitServerMessage,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import { connectionMetrics } from '../network/connectionMetrics'
import type { RoomSocket } from './roomMessaging'
import { type SnapshotSuppression, suppressSnapshot } from './snapshotCadence'
import {
    encodeFullSnapshot,
    encodeWorldInit,
    type NormalizedSnapshot,
    prepareSnapshot,
} from './snapshotStreamEncoding'
import {
    clearSnapshotStream,
    keyframeInterval,
    nextSnapshotStreamId,
    requireFullSnapshot,
    sameSnapshotScope,
    type SnapshotScope,
    type SnapshotStream,
    snapshotStream,
} from './snapshotStreamState'

export interface SnapshotSendOptions {
    playerId?: string
    clockResumeRevision?: number
    stepMs?: number
    deltas?: boolean
    adaptive?: boolean
    urgent?: boolean
    onSent?: (
        reference: { streamId: number; seq: number },
        serverTime: number
    ) => void
}

export function sendWorldInit(
    socket: RoomSocket,
    message: Omit<WorldInitServerMessage, 'streamId' | 'seq'>,
    options: SnapshotSendOptions = {}
): boolean {
    const stream = snapshotStream(socket)
    const normalized = prepareSnapshot(message.snapshot, 0)
    const scope = snapshotScope(normalized.snapshot, {
        ...options,
        playerId: message.playerId,
    })
    const streamId = nextSnapshotStreamId()
    const payload = encodeWorldInit(message, normalized, streamId)
    if (!sendState(socket, payload, 'init')) {
        return false
    }
    commitFrame(stream, normalized, scope, streamId, 0, true)
    const metrics = connectionMetrics(socket)
    if (metrics !== undefined) {
        metrics.characterId = message.playerId
    }
    options.onSent?.({ streamId, seq: 0 }, normalized.snapshot.serverTime)
    return true
}

function hasPendingData(socket: RoomSocket): boolean {
    const transport: Partial<RoomSocket> = socket
    const buffered = transport.getBufferedAmount?.() ?? 0
    if (buffered === 0) {
        return false
    }
    connectionMetrics(socket)?.skip(buffered)
    return true
}

/** A skipped or dropped frame never becomes the base of a future delta. */
export function sendSnapshot(
    socket: RoomSocket,
    build: () => WorldSnapshot,
    options: SnapshotSendOptions = {}
): void {
    const stream = snapshotStream(socket)
    if (hasPendingData(socket)) {
        stream.deliveryPending = true
        return
    }
    const started = performance.now()
    const raw = build()
    const normalized = prepareSnapshot(
        raw,
        options.stepMs ?? raw.stepMs ?? 0,
        stream
    )
    const scope = snapshotScope(normalized.snapshot, options)
    prepareFullReason(stream, scope, normalized.snapshot.serverTime)
    const reset = stream.pendingFull === 'reset'
    const streamId = reset ? nextSnapshotStreamId() : stream.streamId
    const seq = reset ? 0 : stream.seq + 1
    const frame = chooseFrame(stream, normalized, streamId, seq, options)
    const metrics = connectionMetrics(socket)
    metrics?.prepared(performance.now() - started)
    if (typeof frame === 'string') {
        metrics?.suppressed(frame)
        return
    }
    if (!sendState(socket, frame.payload)) {
        stream.deliveryPending = true
        return
    }
    commitFrame(stream, normalized, scope, streamId, seq, frame.full)
    options.onSent?.({ streamId, seq }, normalized.snapshot.serverTime)
}

function snapshotScope(
    snapshot: WorldSnapshot,
    options: SnapshotSendOptions
): SnapshotScope {
    return {
        playerId: options.playerId,
        serverEpoch: snapshot.serverEpoch,
        locationId: snapshot.location?.id,
        clockResumeRevision: options.clockResumeRevision ?? 0,
    }
}

function prepareFullReason(
    stream: SnapshotStream,
    scope: SnapshotScope,
    now: number
): void {
    if (
        stream.baseline === undefined ||
        !sameSnapshotScope(stream.scope, scope)
    ) {
        requireFullSnapshot(stream, 'reset')
    }
    if (now >= stream.keyframeAt) {
        requireFullSnapshot(stream, 'periodic')
    }
    if (stream.pendingResync && now >= stream.resyncEligibleAt) {
        requireFullSnapshot(stream, 'resync')
    }
}

function chooseFrame(
    stream: SnapshotStream,
    normalized: NormalizedSnapshot,
    streamId: number,
    seq: number,
    options: SnapshotSendOptions
): { payload: string; full: boolean } | SnapshotSuppression {
    const full = () => ({
        payload: encodeFullSnapshot(normalized, streamId, seq),
        full: true,
    })
    if (
        stream.pendingFull !== undefined ||
        stream.baseline === undefined ||
        !deltasEnabled(options)
    ) {
        return full()
    }
    try {
        const patch = normalized.unchanged
            ? undefined
            : diffSnapshots(stream.baseline, normalized.snapshot)
        if (adaptiveEnabled(stream, options)) {
            const reason = suppressSnapshot(
                stream.baseline,
                normalized.snapshot,
                patch,
                options.playerId
            )
            if (reason !== undefined) {
                return reason
            }
        }
        const delta = encodeDelta(
            normalized.snapshot,
            streamId,
            seq,
            stream.seq,
            patch
        )
        const deltaBytes = Buffer.byteLength(delta)
        // The UTF-8 envelope is always longer than the JSON body's UTF-16 length.
        if (
            deltaBytes <=
            normalized.content.scene.length +
                normalized.content.characters.length
        ) {
            return { payload: delta, full: false }
        }
        const candidate = full()
        if (deltaBytes < Buffer.byteLength(candidate.payload)) {
            return { payload: delta, full: false }
        }
        requireFullSnapshot(stream, 'size')
        return candidate
    } catch (error) {
        if (!(error instanceof SnapshotPatchError)) {
            throw error
        }
    }
    requireFullSnapshot(stream, 'size')
    return full()
}

function encodeDelta(
    snapshot: WorldSnapshot,
    streamId: number,
    seq: number,
    baseSeq: number,
    patch: SnapshotDeltaServerMessage['patch']
): string {
    const message: SnapshotDeltaServerMessage = {
        type: 'snapshot_delta',
        streamId,
        baseSeq,
        seq,
        tick: snapshot.tick,
        serverTime: snapshot.serverTime,
        ...(snapshot.realTime === undefined
            ? {}
            : { realTime: snapshot.realTime }),
        stepMs: snapshot.stepMs ?? 0,
        ...(patch === undefined ? {} : { patch }),
    }
    return JSON.stringify(message)
}

function adaptiveEnabled(
    stream: SnapshotStream,
    options: SnapshotSendOptions
): boolean {
    return (
        !stream.deliveryPending &&
        !stream.pendingResync &&
        options.urgent !== true &&
        (options.adaptive ?? process.env['GAME_SNAPSHOT_CADENCE'] !== '0')
    )
}

function deltasEnabled(options: SnapshotSendOptions): boolean {
    return options.deltas ?? process.env['GAME_SNAPSHOT_DELTAS'] !== '0'
}

function commitFrame(
    stream: SnapshotStream,
    normalized: NormalizedSnapshot,
    scope: SnapshotScope,
    streamId: number,
    seq: number,
    full: boolean
): void {
    const { snapshot, content } = normalized
    stream.baseline = snapshot
    stream.baselineContent = content
    stream.deliveryPending = false
    stream.scope = scope
    stream.streamId = streamId
    stream.seq = seq
    if (!full) {
        return
    }
    stream.keyframeAt =
        snapshot.serverTime + keyframeInterval(streamId, stream.keyframeOffset)
    stream.pendingFull = undefined
    if (stream.pendingResync) {
        stream.lastResyncAt = snapshot.serverTime
    }
    stream.pendingResync = false
}

function sendState(
    socket: RoomSocket,
    payload: string,
    kind: 'init' | 'snapshot' = 'snapshot'
): boolean {
    const snapshot = kind === 'snapshot'
    try {
        const result = socket.send(payload, true)
        connectionMetrics(socket)?.sent(payload, result, snapshot)
        return result > 0 || result === -1
    } catch {
        connectionMetrics(socket)?.sent(payload, 0, snapshot)
        if (snapshot) {
            closeSnapshotSocket(socket)
        }
        return false
    }
}

export function closeSnapshotSocket(socket: RoomSocket): void {
    clearSnapshotStream(socket)
    const transport: Partial<RoomSocket> = socket
    try {
        transport.close?.(1011, 'Snapshot stream unavailable')
    } catch {
        /* Already closed. */
    }
}
