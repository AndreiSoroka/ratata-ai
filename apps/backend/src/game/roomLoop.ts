import type { NpcAiCoordinator } from '../ai/coordinator'
import type { NetworkDiagnostics } from '../network/networkDiagnostics'
import { checkHeartbeats } from '../network/socketHeartbeat'
import { spoilFoodAfterPause } from './foodSpoilage'
import { advanceRoomSimulation, type SimulationContext } from './roomSimulation'
import { forgetWellVisits } from './roomWellVisits'
import { roomTickMs, type WorldClock } from './worldClock'

export { roomTickMs } from './worldClock'

/** Runs the room on logical time, without accumulating paused intervals as movement. */
export class RoomLoop {
    private timer: ReturnType<typeof setInterval> | undefined
    private lastTickAt: number
    public tick = 0

    public constructor(
        private readonly clock: WorldClock,
        private readonly context: () => Omit<
            SimulationContext,
            'now' | 'deltaMs' | 'advanceAmbient'
        >,
        private readonly ai: () => NpcAiCoordinator | undefined,
        private readonly refreshPresence: () => boolean,
        private readonly network?: NetworkDiagnostics
    ) {
        this.lastTickAt = clock.now()
    }

    public start(): void {
        if (this.timer !== undefined) {
            return
        }
        this.network?.start()
        this.timer = setInterval(() => {
            const start = performance.now()
            const paused = this.clock.paused
            this.advance()
            this.network?.tick(start, performance.now(), paused)
        }, roomTickMs)
        this.ai()?.start()
    }

    public stop(): void {
        this.ai()?.stop()
        forgetWellVisits(this.context().room)
        if (this.timer !== undefined) {
            clearInterval(this.timer)
            this.timer = undefined
            this.network?.stop()
        }
    }

    public resume(): void {
        this.lastTickAt = this.clock.now()
        const { room, characters, world } = this.context()
        spoilFoodAfterPause(room, characters.values(), world)
    }

    private advance(): void {
        const context = this.context()
        checkHeartbeats(context.connections.keys(), performance.now(), (ws) =>
            context.room.handleClose(ws)
        )
        // A party reservation expires even when the last player paused the world.
        context.parties.expireDisconnected(
            this.clock.realNow(),
            this.clock.now()
        )
        context.room.social.society.background(
            this.clock.realNow(),
            this.clock.now()
        )
        const ai = this.ai()
        if (this.clock.paused) {
            ai?.ambient.suspend()
            return
        }
        const now = this.clock.now()
        const deltaMs = Math.max(1, Math.min(250, now - this.lastTickAt))
        this.lastTickAt = now
        this.tick += 1
        context.room.social.npcSpeech.turns.advance(now)
        ai?.beforeTick(now)
        context.onEvents(context.life.ashRites.advance(now))
        advanceRoomSimulation({
            ...context,
            now,
            deltaMs,
            observeAttackResolution: ai?.observeAttackResolution,
            advanceAmbient: ai?.ambient.advance,
        })
        if (!this.refreshPresence()) {
            ai?.afterTick(now)
        }
    }
}
