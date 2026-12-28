import {
    applySnapshotPatch,
    type LocalizedMessage,
    type SnapshotServerMessage,
    type WorldInitServerMessage,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { SnapshotStream } from './snapshotStreamState'

export interface NormalizedSnapshot {
    snapshot: WorldSnapshot
    content: NonNullable<SnapshotStream['baselineContent']>
    unchanged: boolean
}

/** Keep clocks outside the comparison. Only accepted, detached wire data can be shared. */
export function prepareSnapshot(
    snapshot: WorldSnapshot,
    stepMs: number,
    stream?: SnapshotStream
): NormalizedSnapshot {
    // Keep independently changing branches separate. A walking actor should not
    // force another JSON.parse and recursive diff of all items and world objects.
    const characters = JSON.stringify(snapshot.characters)
    const scene = JSON.stringify({
        ...snapshot,
        characters: undefined,
        tick: undefined,
        serverTime: undefined,
        realTime: undefined,
        stepMs: undefined,
        adventure: projectNotice(snapshot.adventure),
        party: projectNotice(snapshot.party),
    })
    const { tick, serverTime, realTime } = snapshot
    const meta = {
        tick,
        serverTime,
        stepMs: validStepMs(stepMs),
        ...(realTime === undefined ? {} : { realTime }),
    }
    const base = stream?.baseline
    const sameScene =
        base !== undefined && stream?.baselineContent?.scene === scene
    const sameActors =
        base !== undefined && stream?.baselineContent?.characters === characters
    const detached = sameScene
        ? applySnapshotPatch(base, undefined, meta)
        : Object.assign(JSON.parse(scene) as WorldSnapshot, meta)
    detached.characters = sameActors
        ? base.characters
        : (JSON.parse(characters) as WorldSnapshot['characters'])
    return {
        snapshot: detached,
        content: { scene, characters },
        unchanged: sameScene && sameActors,
    }
}

function projectNotice<
    T extends { notice: string | null; noticeMessage?: LocalizedMessage },
>(view: T | undefined): T | undefined {
    return view?.noticeMessage === undefined ? view : { ...view, notice: null }
}

export function validStepMs(stepMs: number): number {
    return Number.isFinite(stepMs) && stepMs >= 1 && stepMs <= 250 ? stepMs : 0
}

export function encodeFullSnapshot(
    normalized: NormalizedSnapshot,
    streamId: number,
    seq: number
): string {
    const envelope: Omit<SnapshotServerMessage, 'snapshot'> = {
        type: 'snapshot',
        streamId,
        seq,
    }
    return encodeSnapshotEnvelope(envelope, normalized)
}

export function encodeWorldInit(
    message: Omit<WorldInitServerMessage, 'streamId' | 'seq'>,
    normalized: NormalizedSnapshot,
    streamId: number
): string {
    const envelope: Omit<WorldInitServerMessage, 'snapshot'> = {
        type: 'world_init',
        protocolVersion: message.protocolVersion,
        map: message.map,
        playerId: message.playerId,
        ...(message.resumeToken === undefined
            ? {}
            : { resumeToken: message.resumeToken }),
        ...(message.connectionToken === undefined
            ? {}
            : { connectionToken: message.connectionToken }),
        tickMs: message.tickMs,
        streamId,
        seq: 0,
    }
    return encodeSnapshotEnvelope(envelope, normalized)
}

function encodeSnapshotEnvelope(
    envelope: object,
    { content, snapshot }: NormalizedSnapshot
): string {
    const { tick, serverTime, realTime, stepMs } = snapshot
    const clocks = JSON.stringify({ tick, serverTime, realTime, stepMs })
    return `${JSON.stringify(envelope).slice(0, -1)},"snapshot":${content.scene.slice(0, -1)},"characters":${content.characters},${clocks.slice(1)}}`
}
