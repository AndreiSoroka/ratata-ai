import type { GameCharacter } from './character'
import type { EnergyRecoveryRate } from './characterRecovery'
import { roomTickMs } from './worldClock'

type WaitOwner = 'automatic' | 'scenario' | 'lumberjack' | 'miner' | 'trial'

interface WorkInterval {
    from: number
    until: number
}

interface FieldWorkRecovery {
    locationId: string
    lifeStartedAt: number
    deathSequence: number
    swing?: WorkInterval & { latestStartedAt: number }
    precedingSwing?: WorkInterval | undefined
    wait?:
        (WorkInterval & { owner: WaitOwner; confirmedAt: number }) | undefined
    precedingWait?: WorkInterval | undefined
}

const states = new WeakMap<GameCharacter, FieldWorkRecovery>()
const sowing = new WeakMap<GameCharacter, WorkInterval>()

export function pauseSowingEnergyRecovery(
    actor: GameCharacter,
    from: number,
    until: number
): () => void {
    const interval = { from, until }
    sowing.set(actor, interval)
    return () => {
        if (sowing.get(actor) === interval) {
            sowing.delete(actor)
        }
    }
}

function current(actor: GameCharacter): FieldWorkRecovery | undefined {
    const state = states.get(actor)
    if (
        state !== undefined &&
        (!actor.alive ||
            state.locationId !== actor.locationId ||
            state.lifeStartedAt !== actor.lifeStartedAt ||
            state.deathSequence !== actor.deathSequence)
    ) {
        states.delete(actor)
        return undefined
    }
    return state
}

function forActor(actor: GameCharacter): FieldWorkRecovery {
    const state = current(actor) ?? {
        locationId: actor.locationId,
        lifeStartedAt: actor.lifeStartedAt,
        deathSequence: actor.deathSequence,
    }
    states.set(actor, state)
    return state
}

export function recordFieldWorkSwing(
    actor: GameCharacter,
    now: number,
    duration: number
): void {
    const state = forActor(actor)
    if (state.wait !== undefined) {
        state.wait.until = Math.min(now, state.wait.until)
        state.wait.confirmedAt = now
    }
    if (state.swing !== undefined && state.swing.until >= now) {
        state.swing.until = Math.max(state.swing.until, now + duration)
        state.swing.latestStartedAt = now
    } else {
        state.precedingSwing = state.swing
        state.swing = { from: now, until: now + duration, latestStartedAt: now }
    }
}

export function ownsFieldWorkSwingLock(
    actor: GameCharacter,
    startedAt: number,
    now: number
): boolean {
    const swing = current(actor)?.swing
    return (
        swing?.latestStartedAt === startedAt &&
        swing.until === actor.actionLockUntil &&
        swing.until > now
    )
}

export function waitForFieldWorkEnergy(
    actor: GameCharacter,
    owner: WaitOwner,
    now: number,
    decisionMs = roomTickMs
): void {
    const state = forActor(actor)
    if (state.wait?.owner === owner && state.wait.until >= now) {
        state.wait.until = now + decisionMs
        state.wait.confirmedAt = now
    } else {
        state.precedingWait = state.wait
        if (state.precedingWait !== undefined) {
            state.precedingWait.until = Math.min(now, state.precedingWait.until)
        }
        state.wait = {
            owner,
            from: now,
            until: now + decisionMs,
            confirmedAt: now,
        }
    }
}

export function stopFieldWorkEnergyWait(
    actor: GameCharacter,
    owner: WaitOwner,
    now?: number
): void {
    const state = current(actor)
    if (state?.wait?.owner !== owner) {
        return
    }
    state.wait.until = Math.min(now ?? state.wait.confirmedAt, state.wait.until)
    state.wait.confirmedAt = state.wait.until
}

/** Keep the existing recovery rates and attribute each part of the tick to its actual activity. */
export function fieldWorkEnergyRate(
    actor: GameCharacter,
    normal: EnergyRecoveryRate,
    laborRate: () => EnergyRecoveryRate,
    since: number
): EnergyRecoveryRate {
    const rate = laborAdjustedRate(actor, normal, laborRate, since)
    const pause = sowing.get(actor)
    if (pause === undefined) {
        return rate
    }
    // Both natural recovery and the Road Song use this same rate. Score only the
    // parts of a tick before and after the authoritative sowing interval.
    return (now, deltaMs) =>
        deltaMs > 0
            ? (spanRecovery(rate, now - deltaMs, Math.min(now, pause.from)) +
                  spanRecovery(
                      rate,
                      Math.max(now - deltaMs, pause.until),
                      now
                  )) /
              deltaMs
            : 0
}

function laborAdjustedRate(
    actor: GameCharacter,
    normal: EnergyRecoveryRate,
    laborRate: () => EnergyRecoveryRate,
    since: number
): EnergyRecoveryRate {
    const state = current(actor)
    if (state === undefined) {
        return normal
    }
    const intervals = [
        state.precedingSwing,
        state.swing,
        state.precedingWait,
        state.wait,
    ]
        .filter(
            (part): part is WorkInterval =>
                part !== undefined && part.until > since
        )
        .sort((a, b) => a.from - b.from)
    if (intervals.length === 0) {
        states.delete(actor)
        return normal
    }
    return mixedRate(
        intervals.map(({ from, until }) => ({ from, until })),
        normal,
        laborRate()
    )
}

function mixedRate(
    intervals: readonly WorkInterval[],
    normal: EnergyRecoveryRate,
    labor: EnergyRecoveryRate
): EnergyRecoveryRate {
    return (now, deltaMs) => {
        if (deltaMs <= 0) {
            return 0
        }
        let from = now - deltaMs
        let recovery = 0
        for (const part of intervals) {
            const begin = Math.max(from, part.from)
            const end = Math.min(now, part.until)
            if (begin >= end) {
                continue
            }
            recovery +=
                spanRecovery(normal, from, begin) +
                spanRecovery(labor, begin, end)
            from = end
        }
        return (recovery + spanRecovery(normal, from, now)) / deltaMs
    }
}

function spanRecovery(
    rate: EnergyRecoveryRate,
    from: number,
    until: number
): number {
    return until > from ? rate(until, until - from) * (until - from) : 0
}
