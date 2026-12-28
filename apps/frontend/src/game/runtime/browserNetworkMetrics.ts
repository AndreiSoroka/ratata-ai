import type { BrowserNetworkReport, ClientMessage } from '@my-game-ratata/contracts'

import { MovementMetrics } from './movementMetrics'

const reportIntervalMs = 5_000
const longFrameMs = 50
const round = (value: number) => Math.round(value * 10) / 10

class Measurements {
    public count = 0
    public max = 0
    public total = 0

    public add(ms: number): void {
        this.count++
        this.total += ms
        this.max = Math.max(this.max, ms)
    }

    public get average(): number {
        return this.count === 0 ? 0 : round(this.total / this.count)
    }
}

function emptyWindow() {
    return {
        rtt: new Measurements(),
        frames: new Measurements(),
        gaps: new Measurements(),
        longFrames: 0,
        snapshots: 0,
        jitterMaxMs: 0,
        unanswered: 0,
    }
}

/** Measure application RTT independently of the movement estimator's one-probe window. */
export class BrowserNetworkMetrics {
    public readonly movement = new MovementMetrics()
    private readonly probes = new Map<number, number>()
    private samples = emptyWindow()
    private since = performance.now()
    private lastRtt: number | undefined
    private lastFrame: number | undefined
    private lastSnapshot: number | undefined
    private loading = false
    private loadedDuringWindow = false
    private hidden = false

    public begin(): void {
        this.movement.take()
        this.movement.reset()
        this.samples = emptyWindow()
        this.since = performance.now()
        this.hidden = this.loadedDuringWindow = this.loading = false
        this.clearIntervals()
    }

    public setMapLoading(loading: boolean): void {
        if (loading) this.movement.cancel()
        this.loading = loading
        this.loadedDuringWindow ||= loading
        this.lastFrame = undefined
    }

    public readonly frame = (): void => {
        if (this.hidden || this.loading) return
        const now = performance.now()
        this.movement.drawn(now)
        if (this.lastFrame !== undefined) {
            const elapsed = now - this.lastFrame
            this.samples.frames.add(elapsed)
            if (elapsed >= longFrameMs) this.samples.longFrames++
        }
        this.lastFrame = now
    }

    public input(message: ClientMessage): void {
        if (!this.hidden && !this.loading) this.movement.input(message)
    }

    public snapshot(): void {
        if (this.hidden) return
        const now = performance.now()
        this.samples.snapshots++
        if (this.lastSnapshot !== undefined) this.samples.gaps.add(now - this.lastSnapshot)
        this.lastSnapshot = now
    }

    public sent(id: number, now: number): BrowserNetworkReport | undefined {
        // Count probes still unanswered at the next send, but measure late replies too.
        if (this.probes.has(id - 1)) this.samples.unanswered++
        this.probes.delete(id - 30)
        this.probes.set(id, now)
        if (now - this.since >= reportIntervalMs - 10) return this.take(now)
    }

    public received(id: number, now: number): void {
        const sent = this.probes.get(id)
        if (sent === undefined) return
        this.probes.delete(id)
        const rtt = now - sent
        if (!Number.isFinite(rtt) || rtt < 0) return
        this.samples.rtt.add(rtt)
        if (this.lastRtt !== undefined) {
            this.samples.jitterMaxMs = Math.max(
                this.samples.jitterMaxMs,
                Math.abs(this.lastRtt - rtt)
            )
        }
        this.lastRtt = rtt
    }

    public visibility(hidden: boolean): BrowserNetworkReport | undefined {
        if (this.hidden === hidden) return
        this.hidden = hidden
        this.clearIntervals()
        const now = performance.now()
        // A resume marks the start of a visible window. Time spent hidden isn't a stall.
        if (!hidden) this.since = now
        return this.take(now)
    }

    private clearIntervals(): void {
        this.movement.cancel()
        this.probes.clear()
        this.lastFrame = this.lastSnapshot = this.lastRtt = undefined
    }

    private take(now: number): BrowserNetworkReport {
        const { frames, gaps, rtt, longFrames, snapshots, jitterMaxMs, unanswered } = this.samples
        const durationMs = Math.round(now - this.since)
        const mapLoading = this.loadedDuringWindow || this.loading
        this.since = now
        this.loadedDuringWindow = this.loading
        this.samples = emptyWindow()
        return {
            durationMs,
            hidden: this.hidden,
            mapLoading,
            replies: rtt.count,
            rttAvgMs: rtt.average,
            rttMaxMs: round(rtt.max),
            jitterMaxMs: round(jitterMaxMs),
            unanswered,
            snapshots,
            gapAvgMs: gaps.average,
            gapMaxMs: round(gaps.max),
            fps: frames.total > 0 ? round((frames.count * 1000) / frames.total) : 0,
            frameMaxMs: round(frames.max),
            longFrames,
            ...this.movement.take(),
        }
    }
}
