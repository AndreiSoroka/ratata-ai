import type {
    BrowserNetworkReport,
    ClientMessage,
    StopCorrectionRequest,
    Vector2,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

type MovementSamples = Pick<
    BrowserNetworkReport,
    'inputConfirmedMaxMs' | 'inputDrawnMaxMs' | 'stopReplyMaxMs' | 'stopCorrectionMaxPx'
>
interface Start {
    at: number
    axis: Vector2
    origin: Vector2
    drawn: Vector2
    confirmed: boolean
}

const expiresMs = 5000

/** Local observations only. Never feed these timings back into motion or the gameplay clock. */
export class MovementMetrics {
    public readDrawn: (() => Vector2 | undefined) | undefined
    private position: Vector2 | undefined
    private start: Start | undefined
    private stop: { at: number; request: StopCorrectionRequest } | undefined
    private samples: MovementSamples = {}

    public cancel(): void {
        this.start = this.stop = undefined
    }

    public reset(): void {
        this.cancel()
        this.position = undefined
    }

    public input(message: ClientMessage): void {
        if (message.type === 'release_input' || message.type === 'move_to') this.cancel()
        if (message.type !== 'move_input' || !this.position) return
        const { axis, stopCorrection } = message
        const at = performance.now()
        this.start = undefined
        if (stopCorrection) this.stop = { at, request: stopCorrection }
        if (axis.x || axis.y) {
            this.start = {
                at,
                axis,
                origin: this.position,
                drawn: this.readDrawn?.() ?? this.position,
                confirmed: false,
            }
        }
    }

    public observe(snapshot: WorldSnapshot, playerId: string | undefined): void {
        const owner = snapshot.characters.find((actor) => actor.id === playerId)
        if (!owner?.alive) return this.reset()
        this.position = owner.position
        if (!this.start && !this.stop) return
        const now = performance.now()
        if (this.stop) return this.observeStop(snapshot, owner.position, now)
        const start = this.start
        if (!start || start.confirmed) return
        if (now - start.at > expiresMs) this.start = undefined
        else if (advanced(start.origin, owner.position, start.axis)) {
            start.confirmed = true
            this.record('inputConfirmedMaxMs', now - start.at)
        }
    }

    private observeStop(snapshot: WorldSnapshot, position: Vector2, now: number): void {
        if (this.stop && now - this.stop.at > expiresMs) return this.cancel()
        if (this.stop && snapshot.stopCorrection?.id === this.stop.request.id) {
            const point = this.stop.request.position
            this.record('stopReplyMaxMs', now - this.stop.at)
            this.record(
                'stopCorrectionMaxPx',
                Math.hypot(position.x - point.x, position.y - point.y)
            )
            // Until this receipt, displacement may belong to the previous input.
            // Keep the restart timestamp but exclude the correction itself from both samples.
            if (this.start) {
                this.start.origin = position
                if (advanced(this.start.drawn, position, this.start.axis))
                    this.start.drawn = position
            }
            this.stop = undefined
        }
    }

    public drawn(now: number): void {
        const start = this.start
        if (!start?.confirmed) return
        if (now - start.at > expiresMs) {
            this.start = undefined
            return
        }
        const point = this.readDrawn?.()
        if (point && advanced(start.drawn, point, start.axis)) {
            this.record('inputDrawnMaxMs', now - start.at)
            this.start = undefined
        }
    }

    public take(): MovementSamples {
        const result = this.samples
        this.samples = {}
        return result
    }

    private record(field: keyof MovementSamples, value: number): void {
        this.samples[field] = Math.max(this.samples[field] ?? 0, Math.round(10 * value) / 10)
    }
}

function advanced(from: Vector2, to: Vector2, axis: Vector2): boolean {
    return (to.x - from.x) * axis.x + (to.y - from.y) * axis.y > 0.001
}
