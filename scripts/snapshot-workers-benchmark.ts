import assert from 'node:assert/strict'
import { isMainThread, parentPort, Worker } from 'node:worker_threads'

import type { WorldSnapshot } from '@my-game-ratata/contracts'

import type { RoomSocket } from '../apps/backend/src/game/roomMessaging'
import type { SnapshotBroadcast } from '../apps/backend/src/game/roomSnapshot'
import { socketViewport } from '../apps/backend/src/game/roomViewport'
import { sendSnapshot } from '../apps/backend/src/game/snapshotStream'
import { round } from './snapshot-benchmark-metrics'

interface View {
    playerId: string
    snapshot: WorldSnapshot
}

interface Packet {
    playerId: string
    payload: string
}

const frames = 100
const warmup = 20
const players = 5

// Each stream stays on the same thread. Only the test sink assumes reliable delivery.
function encoder() {
    const sockets = new Map<string, RoomSocket>()
    const replies: Packet[] = []
    return (batch: View[]) => {
        replies.length = 0
        for (const { playerId, snapshot } of batch) {
            let socket = sockets.get(playerId)
            if (!socket) {
                socket = {
                    data: { socketId: playerId },
                    getBufferedAmount: () => 0,
                    send: (payload: string) =>
                        replies.push({ playerId, payload }),
                } as unknown as RoomSocket
                sockets.set(playerId, socket)
            }
            sendSnapshot(socket, () => snapshot, {
                playerId,
                stepMs: 50,
                deltas: true,
                adaptive: true,
            })
        }
        return replies
    }
}

function distribution(ms: number[]) {
    const sorted = ms.toSorted((a, b) => a - b)
    return {
        mean: round(ms.reduce((a, b) => a + b, 0) / ms.length),
        p95: round(sorted[Math.ceil(ms.length * 0.95) - 1]!),
    }
}

// Compare identical legal observer views. Keep simulation and permissions on the main thread.
async function cityFrames() {
    const { createRoom, join } = await import('./room-tick-benchmark')
    let now = Date.now()
    const room = createRoom('city', () => now)
    try {
        const clients = Array.from({ length: players }, (_, i) => join(room, i))
        function project(broadcast?: SnapshotBroadcast) {
            return clients.map(({ actor, socket }) => ({
                playerId: actor.id,
                snapshot: room.snapshot(
                    now,
                    actor.locationId,
                    actor.id,
                    broadcast,
                    socketViewport(socket, actor.id, actor.locationId)
                ),
            }))
        }
        const data: View[][] = []
        const separate: number[] = []
        const shared: number[] = []
        for (let i = 0; i < frames + warmup; i++) {
            now += 50
            room['loop']['advance']()
            // Alternate order so that neither mode is always the first reader.
            for (const cache of i % 2 ? [true, false] : [false, true]) {
                const start = performance.now()
                const views = project(
                    cache
                        ? { characters: new Map(), locations: new Map() }
                        : undefined
                )
                const elapsed = performance.now() - start
                if (i >= warmup) (cache ? shared : separate).push(elapsed)
                if (cache) data.push(views)
            }
        }
        // Check the final observer views outside the measured projection loop.
        assert.deepStrictEqual(
            project({ characters: new Map(), locations: new Map() }),
            project(),
            'Shared projection changed a player view'
        )
        console.info(
            JSON.stringify({
                players,
                frames,
                projectionMs: {
                    separate: distribution(separate),
                    shared: distribution(shared),
                },
            })
        )
        return data
    } finally {
        room.stop()
    }
}

function dispatch(worker: Worker, batch: View[]): Promise<Packet[]> {
    return new Promise((resolve, reject) => {
        const failed = (error: Error) => reject(error)
        worker.once('error', failed)
        worker.once('message', (payloads: Packet[]) => {
            worker.off('error', failed)
            resolve(payloads)
        })
        worker.postMessage(batch)
    })
}

async function measure(data: View[][], count: number) {
    const workers = Array.from(
        { length: count },
        () => new Worker(import.meta.filename)
    )
    const local = encoder()
    const ready: number[] = []
    const submit: number[] = []
    const sent: string[][] = []
    try {
        for (const [index, frame] of data.entries()) {
            const start = performance.now()
            const jobs = workers.map((worker, slot) =>
                dispatch(
                    worker,
                    frame.filter((_, i) => i % count === slot)
                )
            )
            const submitted = performance.now()
            const payloads = count
                ? (await Promise.all(jobs)).flat()
                : local(frame)
            const done = performance.now()
            if (index >= warmup) {
                ready.push(done - start)
                submit.push((count ? submitted : done) - start)
            }
            // Stream IDs are allocated independently in each isolate.
            sent.push(
                payloads
                    .map(
                        ({ playerId, payload }) =>
                            playerId +
                            ':' +
                            payload.replace(/"streamId":\d+/, '"streamId":0')
                    )
                    .sort()
            )
        }
        console.info(
            JSON.stringify({
                workers: count,
                mainMs: distribution(submit),
                allPacketsReadyMs: distribution(ready),
            })
        )
        return sent
    } finally {
        await Promise.all(workers.map((worker) => worker.terminate()))
    }
}

if (isMainThread) {
    const data = await cityFrames()
    const reference = await measure(data, 0)
    for (const count of [1, 2, 4]) {
        const result = await measure(data, count)
        assert.ok(
            result.every(
                (packets, i) =>
                    packets.length === reference[i]?.length &&
                    packets.every((packet, j) => packet === reference[i]?.[j])
            ),
            'Worker output differs from synchronous encoding'
        )
    }
} else {
    const encode = encoder()
    parentPort!.on('message', (batch: View[]) =>
        parentPort!.postMessage(encode(batch))
    )
}
