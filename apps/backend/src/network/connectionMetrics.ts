import type { BrowserNetworkReport } from '@my-game-ratata/contracts'

import type { RoomSocket } from '../game/roomMessaging'

const connections = new WeakMap<RoomSocket, ConnectionMetrics>()

export function connectionMetrics(
    socket: RoomSocket
): ConnectionMetrics | undefined {
    return connections.get(socket)
}

function emptyWindow() {
    return {
        bytes: 0,
        bufferedMaxBytes: 0,
        queued: 0,
        dropped: 0,
        snapshots: 0,
        skipped: 0,
        suppressedIdle: 0,
        suppressedMotion: 0,
        resyncs: 0,
        prepareMs: 0,
        prepareMaxMs: 0,
        prepared: 0,
        browser: [] as Array<BrowserNetworkReport & { receivedAt: string }>,
    }
}

export class ConnectionMetrics {
    public characterId?: string
    private samples = emptyWindow()
    private hidden = false

    public constructor(private readonly socket: RoomSocket) {
        connections.set(socket, this)
    }

    public detach(): void {
        connections.delete(this.socket)
    }

    public observeBrowser(report: BrowserNetworkReport): void {
        this.hidden = report.hidden
        const reports = this.samples.browser
        // A visibility change can produce an extra report. Bound untrusted bursts.
        if (reports.length === 4) {
            reports.shift()
        }
        reports.push({ ...report, receivedAt: new Date().toISOString() })
    }

    public resync(): void {
        this.samples.resyncs++
    }

    public skip(bufferedBytes: number): void {
        this.samples.skipped++
        this.samples.bufferedMaxBytes = Math.max(
            this.samples.bufferedMaxBytes,
            bufferedBytes
        )
    }

    public prepared(elapsed: number): void {
        this.samples.prepared++
        this.samples.prepareMs += elapsed
        this.samples.prepareMaxMs = Math.max(this.samples.prepareMaxMs, elapsed)
    }

    public suppressed(reason: 'idle' | 'motion'): void {
        if (reason === 'idle') {
            this.samples.suppressedIdle++
        } else {
            this.samples.suppressedMotion++
        }
    }

    public sent(payload: string, result: number, snapshot = false): void {
        if (result === 0) {
            this.samples.dropped++
            if (snapshot) {
                this.samples.skipped++
            }
            return
        }
        if (result === -1) {
            this.samples.queued++
            this.samples.bufferedMaxBytes = Math.max(
                this.samples.bufferedMaxBytes,
                this.socket.getBufferedAmount()
            )
        }
        if (snapshot) {
            this.samples.snapshots++
        }
        this.samples.bytes += Buffer.byteLength(payload)
    }

    public take() {
        const { prepareMs, prepared, prepareMaxMs, ...stats } = this.samples
        this.samples = emptyWindow()
        return {
            connectionId: this.socket.data.socketId,
            characterId: this.characterId ?? null,
            hidden: this.hidden,
            ...stats,
            prepareTotalMs: Math.round(100 * prepareMs) / 100,
            prepareAvgMs:
                prepared > 0
                    ? Math.round((100 * prepareMs) / prepared) / 100
                    : 0,
            prepareMaxMs: Math.round(100 * prepareMaxMs) / 100,
        }
    }
}
