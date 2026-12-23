import type { RoomSocket } from '../game/roomMessaging'

const intervalMs = 1_000
const timeoutMs = 5_000

interface Heartbeat {
    confirmedAt: number
    nextPingAt: number
    sent: number
    confirmed: number
}

// Only the Bun transport registers sockets. The room loop checks its own
// connections, so replaced sockets cannot time out a later session.
const beats = new WeakMap<RoomSocket, Heartbeat>()

export function startHeartbeat(ws: RoomSocket, now: number): void {
    beats.set(ws, {
        confirmedAt: now,
        nextPingAt: now,
        sent: 0,
        confirmed: 0,
    })
}

export function finishHeartbeat(ws: RoomSocket): boolean {
    return beats.delete(ws)
}

export function confirmHeartbeat(
    ws: RoomSocket,
    data: Buffer,
    now: number
): void {
    const beat = beats.get(ws)
    if (beat === undefined || now - beat.confirmedAt >= timeoutMs) {
        return
    }
    const id = Number(data.toString())
    if (!Number.isSafeInteger(id) || id <= beat.confirmed || id > beat.sent) {
        return
    }
    beat.confirmed = id
    beat.confirmedAt = now
}

export function checkHeartbeats(
    connections: Iterable<RoomSocket>,
    now: number,
    disconnect: (ws: RoomSocket) => void
): void {
    for (const ws of connections) {
        const beat = beats.get(ws)
        if (beat === undefined) {
            continue
        }
        if (now - beat.confirmedAt >= timeoutMs) {
            finishHeartbeat(ws)
            // Release the player even if the peer cannot finish a close handshake.
            disconnect(ws)
            ws.terminate()
        } else if (now >= beat.nextPingAt) {
            beat.nextPingAt = now + intervalMs
            ws.ping(String(++beat.sent))
        }
    }
}
