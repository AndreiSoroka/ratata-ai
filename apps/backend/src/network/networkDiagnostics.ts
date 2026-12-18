import { randomUUID } from 'node:crypto'

import type { RoomSocket } from '../game/roomMessaging'
import { roomTickMs } from '../game/worldClock'
import { ConnectionMetrics } from './connectionMetrics'
import { NetworkLog } from './networkLog'

const windowMs = 5_000
const rounded = (value: number) => Math.round(value * 100) / 100

function emptyWindow() {
    return {
        ticks: 0,
        pausedTicks: 0,
        totalMs: 0,
        maxMs: 0,
        totalDelayMs: 0,
        maxDelayMs: 0,
    }
}

/** All intervals use monotonic wall time, independent of pausing and clamped game steps. */
export class NetworkDiagnostics {
    private readonly sessionId = randomUUID()
    private readonly clients = new Map<RoomSocket, ConnectionMetrics>()
    private since = performance.now()
    private cpu = process.cpuUsage()
    private previous: number | undefined
    private samples = emptyWindow()
    private paused = false

    public constructor(
        private readonly log: Pick<
            NetworkLog,
            'write' | 'dropped'
        > = new NetworkLog()
    ) {}

    public start(): void {
        this.since = performance.now()
        this.cpu = process.cpuUsage()
        this.previous = undefined
    }

    public open(socket: RoomSocket): void {
        this.clients.set(socket, new ConnectionMetrics(socket))
    }

    public close(socket: RoomSocket, closeCode: number): void {
        const client = this.clients.get(socket)
        if (client === undefined) {
            return
        }
        this.log.write({
            at: new Date().toISOString(),
            sessionId: this.sessionId,
            type: 'disconnect',
            closeCode,
            ...client.take(),
        })
        client.detach()
        this.clients.delete(socket)
    }

    public tick(start: number, end: number, paused: boolean): void {
        this.paused = paused
        const stats = this.samples
        if (paused) {
            stats.pausedTicks++
            this.previous = undefined
        } else {
            const delay =
                this.previous === undefined
                    ? 0
                    : Math.max(0, start - this.previous - roomTickMs)
            this.previous = start
            stats.ticks++
            stats.totalMs += end - start
            stats.maxMs = Math.max(stats.maxMs, end - start)
            stats.totalDelayMs += delay
            stats.maxDelayMs = Math.max(stats.maxDelayMs, delay)
        }
        if (end - this.since >= windowMs) {
            this.publish(end)
        }
    }

    public stop(): void {
        this.publish(performance.now(), true)
        for (const client of this.clients.values()) {
            client.detach()
        }
        this.clients.clear()
    }

    private publish(end: number, shutdown = false): void {
        const durationMs = Math.max(1, end - this.since)
        const cpu = process.cpuUsage()
        const usedUs = cpu.user - this.cpu.user + cpu.system - this.cpu.system
        this.cpu = cpu
        this.since = end
        const { ticks, pausedTicks, totalMs, maxMs, totalDelayMs, maxDelayMs } =
            this.samples
        this.samples = emptyWindow()
        const event = {
            at: new Date().toISOString(),
            sessionId: this.sessionId,
            durationMs: rounded(durationMs),
        }
        this.log.write({
            ...event,
            type: 'server',
            cpuPercent: rounded(usedUs / (durationMs * 10)),
            rssBytes: process.memoryUsage().rss,
            paused: this.paused,
            pausedTicks,
            ticks,
            tickAvgMs: rounded(totalMs / Math.max(1, ticks)),
            tickMaxMs: rounded(maxMs),
            delayAvgMs: rounded(totalDelayMs / Math.max(1, ticks)),
            delayMaxMs: rounded(maxDelayMs),
            connections: this.clients.size,
            logDropped: this.log.dropped,
        })
        for (const client of this.clients.values()) {
            this.log.write({
                ...event,
                ...(shutdown
                    ? { type: 'disconnect', shutdown }
                    : { type: 'connection' }),
                ...client.take(),
            })
        }
    }
}
