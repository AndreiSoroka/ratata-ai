const intervalMs = 1_000
const timeoutMs = 3_000

/** Separate from motion sampling, which can stop during a snapshot resync. */
export class ConnectionHeartbeat {
    private interval: ReturnType<typeof setInterval> | undefined
    private timeout: ReturnType<typeof setTimeout> | undefined
    private deadline = Infinity
    private lastProbeAt = 0
    private sent = 0
    private acknowledged = 0

    public constructor(
        private readonly ping: (id: number) => void,
        private readonly stalled: () => void
    ) {}

    public start(): void {
        document.addEventListener('visibilitychange', this.visibility)
        this.visibility()
    }

    public stop(): void {
        document.removeEventListener('visibilitychange', this.visibility)
        this.clear()
    }

    public receive(id: number): void {
        if (
            this.timeout === undefined ||
            document.hidden ||
            !Number.isSafeInteger(id) ||
            id <= this.acknowledged ||
            id > this.sent
        )
            return
        if (performance.now() >= this.deadline) return this.expire()
        this.acknowledged = id
        this.armTimeout()
    }

    private readonly visibility = (): void => {
        this.clear()
        if (document.hidden) return
        // Replies to probes from before the tab was hidden cannot extend this deadline.
        this.acknowledged = this.sent
        this.armTimeout()
        this.interval = setInterval(this.probe, intervalMs)
        this.probe()
    }

    private readonly probe = (): void => {
        if (this.timeout === undefined || document.hidden) return
        const now = performance.now()
        if (now >= this.deadline) return this.expire()
        this.lastProbeAt = now
        this.ping(++this.sent)
    }

    private armTimeout(): void {
        clearTimeout(this.timeout)
        this.deadline = performance.now() + timeoutMs
        this.timeout = setTimeout(this.expire, timeoutMs)
    }

    private readonly expire = (): void => {
        if (this.timeout === undefined || document.hidden) return
        // A synchronous map or WebGL load can block the browser from sending probes or
        // dispatching replies. Require both intervening ticks before declaring a stall.
        if (
            this.sent - this.acknowledged < 2 ||
            performance.now() - this.lastProbeAt >= 2 * intervalMs
        ) {
            this.visibility()
            return
        }
        this.stop()
        this.stalled()
    }

    private clear(): void {
        clearInterval(this.interval)
        clearTimeout(this.timeout)
        this.interval = undefined
        this.timeout = undefined
    }
}
