import type { CharacterSnapshot, Vector2 } from '@my-game-ratata/contracts'

import { motionLineClear, type MotionMap } from './motionCollision'

interface RemoteSample {
    time: number
    position: Vector2
    stepMs: number
    velocity: Vector2
    facing: CharacterSnapshot['facing']
    animation: CharacterSnapshot['animation']
}

const sampleLimit = 8
const bufferTicks = 2
const catchupRate = 1.5

/** All remote characters use the same confirmed endpoints regardless of controller. */
export class RemotePlayerMotion {
    private readonly samples: RemoteSample[] = []
    private newest: RemoteSample
    private before: RemoteSample
    private after: RemoteSample | undefined
    private cursor: number
    private lastFrameAt: number | undefined
    private displayed: Vector2
    private walking = false
    private sparseUntil = -Infinity
    private extraDelay = 0

    public constructor(character: CharacterSnapshot, serverTime: number, stepMs = 0) {
        const sample = createSample(character, serverTime, stepMs)
        this.newest = this.before = sample
        this.cursor = sample.time
        this.displayed = sample.position
    }

    public get position(): Vector2 {
        return this.displayed
    }

    public observe(
        character: CharacterSnapshot,
        serverTime: number,
        map: MotionMap | undefined,
        snap = false,
        stepMs = 0
    ): void {
        const sample = createSample(character, serverTime, stepMs)
        // A long outage has no reliable route to replay between the two positions.
        if (snap || sample.time - this.newest.time > 500) {
            this.snap(sample)
            return
        }
        if (sample.time <= this.newest.time) return

        const sparse = stepMs > 0 && serverTime - this.newest.time > stepMs + 1
        const turn = sparse ? confirmedStepStart(this.newest, sample) : undefined
        if (
            !pathClear(map, this.newest, turn ?? sample) ||
            (turn && !pathClear(map, turn, sample))
        ) {
            this.snap(sample)
            return
        }
        this.append(sample, sparse, turn)
    }

    private append(sample: RemoteSample, sparse: boolean, turn?: RemoteSample): void {
        const previous = this.newest
        if (sparse && (turn || hasDisplacement(previous, sample))) {
            // Keep the extra tick across isolated dense updates such as a turn.
            this.sparseUntil = sample.time + 3 * sample.stepMs
        }
        if (turn) {
            // The held position covers the idle interval. Only play the moving step.
            if (this.cursor >= previous.time && !hasDisplacement(previous, turn))
                this.cursor = turn.time
            this.samples.push(turn)
        }
        this.newest = sample
        this.samples.push(sample)
        while (this.samples.length > sampleLimit) this.samples.shift()
    }

    public frame(
        serverTime: number,
        localTime: number,
        tickMs: number,
        map: MotionMap | undefined
    ): void {
        const previousFrameAt = this.lastFrameAt ?? localTime
        const elapsed = Math.min(2 * tickMs, Math.max(0, localTime - previousFrameAt))
        this.lastFrameAt = Math.max(localTime, previousFrameAt)
        const target = serverTime - this.playbackDelay(serverTime, tickMs, elapsed)
        this.cursor = Math.max(
            this.cursor,
            Math.min(target, this.newest.time, this.cursor + catchupRate * elapsed)
        )
        this.pinBracket()
        const { before, after } = this
        this.walking = false
        this.displayed = before.position
        if (after === undefined || target < before.time || !hasDisplacement(before, after)) return

        if (!pathClear(map, before, after)) {
            // A burst may evict an intermediate turn. Take the confirmed endpoint
            // immediately when the remaining pair has no clear visual segment.
            this.cursor = after.time
            this.before = after
            this.after = undefined
            this.displayed = after.position
            return
        }
        this.walking = before.animation.action === 'walk' || after.animation.action === 'walk'
        const fraction = (this.cursor - before.time) / (after.time - before.time)
        this.displayed = {
            x: before.position.x + (after.position.x - before.position.x) * fraction,
            y: before.position.y + (after.position.y - before.position.y) * fraction,
        }
    }

    public presentation(latest: CharacterSnapshot): CharacterSnapshot {
        const action = latest.animation.action
        if (!latest.alive || latest.movement?.dashing || (action !== 'walk' && action !== 'idle'))
            return latest

        const renderedAction = this.walking ? 'walk' : 'idle'
        const { animation, facing } = this.before
        const startedAt =
            animation.action === renderedAction ? animation.startedAt : this.before.time
        if (
            facing === latest.facing &&
            action === renderedAction &&
            latest.animation.startedAt === startedAt
        )
            return latest
        return { ...latest, facing, animation: { action: renderedAction, startedAt } }
    }

    private playbackDelay(serverTime: number, tickMs: number, elapsed: number): number {
        // Waiting for the first sparse packet can exhaust the confirmed segment under jitter.
        // Start growing the buffer when the next walking update is overdue.
        const overdue =
            this.walking &&
            this.newest.animation.action === 'walk' &&
            this.newest.stepMs > 0 &&
            serverTime - this.newest.time > tickMs + 1
        const extra = overdue || this.newest.time < this.sparseUntil ? tickMs : 0
        this.extraDelay = this.walking ? Math.min(extra, this.extraDelay + elapsed / 2) : extra
        return bufferTicks * tickMs + this.extraDelay
    }

    private pinBracket(): void {
        // The actively displayed bracket stays available when a burst evicts it from the queue.
        if (this.after !== undefined && this.after.time <= this.cursor) {
            this.before = this.after
            this.after = undefined
        }
        for (const sample of this.samples) {
            if (sample.time > this.cursor) {
                if (this.after === undefined || sample.time < this.after.time) this.after = sample
                break
            }
            if (sample.time > this.before.time) this.before = sample
        }
    }

    private snap(sample: RemoteSample): void {
        this.samples.length = 0
        this.newest = this.before = sample
        this.after = undefined
        this.cursor = sample.time
        this.lastFrameAt = undefined
        this.sparseUntil = -Infinity
        this.extraDelay = 0
        this.displayed = sample.position
        this.walking = false
    }
}

function createSample(character: CharacterSnapshot, time: number, stepMs: number): RemoteSample {
    return {
        time,
        stepMs,
        velocity: character.velocity,
        position: { ...character.position },
        facing: character.facing,
        animation: { ...character.animation },
    }
}

/** Velocity is displacement over the last simulation step, even if a publication was skipped. */
function confirmedStepStart(before: RemoteSample, after: RemoteSample): RemoteSample | undefined {
    const time = after.time - after.stepMs
    const x = after.position.x - after.velocity.x
    const y = after.position.y - after.velocity.y
    if (before.animation.action === 'idle') {
        if (after.animation.action !== 'walk' || !hasDisplacement(before, after)) return
        if (Math.hypot(x - before.position.x, y - before.position.y) > 1e-6) return
        return { ...before, time, facing: after.facing }
    }
    if (before.animation.action !== 'walk' || before.stepMs <= 0) return

    // Require agreement with uniform walking up to this point. Never infer a corner
    // from a correction or insert an unnecessary sample on an unchanged straight leg.
    const scale = (time - before.time) / before.stepMs
    const dx = x - before.position.x - before.velocity.x * scale
    const dy = y - before.position.y - before.velocity.y * scale
    if (Math.hypot(dx, dy) > 1e-6) return
    const ratio = after.stepMs / before.stepMs
    if (
        Math.hypot(
            after.velocity.x - before.velocity.x * ratio,
            after.velocity.y - before.velocity.y * ratio
        ) < 1e-6
    )
        return
    return { ...before, time, position: { x, y }, facing: after.facing }
}

function hasDisplacement(before: RemoteSample, after: RemoteSample): boolean {
    return before.position.x !== after.position.x || before.position.y !== after.position.y
}

function pathClear(map: MotionMap | undefined, before: RemoteSample, after: RemoteSample): boolean {
    return (
        map === undefined ||
        !hasDisplacement(before, after) ||
        motionLineClear(map, before.position, after.position)
    )
}
