import {
    ASTRAL_SATIETY_STAR,
    authoredPhrase,
    BAKED_SATIETY_DURATION_MS,
    type GameEventPayload,
    HUNGRY_SATIETY,
    MAX_SATIETY,
    REVIVAL_SATIETY,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasStar } from './constellationActivity'
import { starveCharacter } from './damageEvents'
import { distance } from './math'
import { privateNoticeEvent } from './notices'
import {
    accrueSongsBeforeMeal,
    clearSongPeriods,
    nextSongPeriod,
} from './roadPrayerSatiety'
import type { GameRoom } from './room'

function pointMs(actor: GameCharacter): number {
    return actor.maxSatietyMs / MAX_SATIETY
}
const astralRangeTiles = 5

type HungerWorld = Pick<GameRoom, 'charactersFor' | 'navigationFor'>
type RescueMeal = (at: number) => GameEventPayload[]
interface HungerClock {
    at: number
    protected: boolean
}
interface ProtectionPeriod {
    from: number
    until: number
}
interface BakedSatiety {
    periods: ProtectionPeriod[]
    poisonTimes: number[]
}

const clocks = new WeakMap<GameCharacter, HungerClock>()
const bakedSatiety = new WeakMap<GameCharacter, BakedSatiety>()

export function usesSatiety(actor: GameCharacter): boolean {
    return actor.creatureType !== 'undead' && actor.trainingTarget === undefined
}

export function satietyPoints(actor: GameCharacter): number {
    return actor.satietyReserveMs === 0
        ? 0
        : Math.max(1, Math.floor(actor.satietyReserveMs / pointMs(actor)))
}

export function satietyNeedsFood(
    actor: GameCharacter,
    threshold = HUNGRY_SATIETY
): boolean {
    const clock = clocks.get(actor)
    return (
        canHunger(actor) &&
        actor.satietyReserveMs > 0 &&
        actor.satietyReserveMs <= threshold * pointMs(actor) &&
        clock?.protected !== true &&
        bakedSatietyUntil(actor, clock?.at ?? actor.lifeStartedAt) === undefined
    )
}

export function canRestoreSatiety(actor: GameCharacter): boolean {
    return (
        canHunger(actor) &&
        actor.satietyReserveMs > 0 &&
        actor.satietyReserveMs < actor.maxSatietyMs
    )
}

export function restoreSatiety(actor: GameCharacter, points: number): boolean {
    if (points <= 0 || !canRestoreSatiety(actor)) {
        return false
    }
    actor.satietyReserveMs = Math.min(
        actor.maxSatietyMs,
        actor.satietyReserveMs + points * pointMs(actor)
    )
    return true
}

export function settleSatietyBeforeMeal(
    actor: GameCharacter,
    now: number
): boolean {
    const clock = clocks.get(actor)
    if (!canHunger(actor) || clock === undefined || now <= clock.at) {
        return true
    }
    if (!clock.protected) {
        accrueSongsBeforeMeal(actor, now)
        const reserve = actor.satietyReserveMs
        advanceUnprotectedSatiety(actor, { ...clock }, now, undefined)
        if (actor.satietyReserveMs === 0) {
            // The simulation still needs to check whether a real meal could have saved this life.
            actor.satietyReserveMs = reserve
            return false
        }
    }
    clock.at = now
    return true
}

export function restoreLifeSatiety(
    actor: GameCharacter,
    atSpawn: boolean
): void {
    actor.satietyReserveMs =
        atSpawn || !usesSatiety(actor)
            ? actor.maxSatietyMs
            : REVIVAL_SATIETY * pointMs(actor)
    clearSongPeriods(actor)
    clocks.delete(actor)
    bakedSatiety.delete(actor)
}

export function bakedSatietyUntil(
    actor: GameCharacter,
    now: number
): number | undefined {
    if (!canHunger(actor)) {
        return undefined
    }
    return bakedSatiety
        .get(actor)
        ?.periods.find(({ from, until }) => from <= now && now < until)?.until
}

export function canRefreshBakedSatiety(
    actor: GameCharacter,
    now: number
): boolean {
    return (
        canHunger(actor) &&
        bakedSatiety.get(actor)?.poisonTimes.includes(now) !== true &&
        (bakedSatietyUntil(actor, now) ?? now) < now + BAKED_SATIETY_DURATION_MS
    )
}

export function refreshBakedSatiety(actor: GameCharacter, now: number): void {
    const state = bakedSatietyFor(actor)
    const nextPoison = state.poisonTimes.find((at) => at >= now)
    const until = Math.min(
        now + BAKED_SATIETY_DURATION_MS,
        nextPoison ?? Infinity
    )
    if (until <= now) {
        return
    }
    const merged = { from: now, until }
    state.periods = state.periods.filter((period) => {
        if (period.until < merged.from || period.from > merged.until) {
            return true
        }
        merged.from = Math.min(merged.from, period.from)
        merged.until = Math.max(merged.until, period.until)
        return false
    })
    state.periods.push(merged)
    state.periods.sort((a, b) => a.from - b.from)
}

export function clearBakedSatietyForPoison(
    actor: GameCharacter,
    now: number
): void {
    const state = bakedSatietyFor(actor)
    if (state.poisonTimes.at(-1) !== now) {
        state.poisonTimes.push(now)
    }
    for (const period of state.periods) {
        if (period.from <= now && period.until > now) {
            period.until = now
        }
    }
}

function bakedSatietyFor(actor: GameCharacter): BakedSatiety {
    const existing = bakedSatiety.get(actor)
    if (existing !== undefined) {
        return existing
    }
    const state = { periods: [], poisonTimes: [] }
    bakedSatiety.set(actor, state)
    return state
}

export function advanceCharacterSatiety(
    actor: GameCharacter,
    now: number,
    world: HungerWorld,
    rescue?: RescueMeal
): GameEventPayload[] {
    const previous = clocks.get(actor)
    const at = Math.max(now, previous?.at ?? Math.min(now, actor.lifeStartedAt))
    if (!canHunger(actor)) {
        if (usesSatiety(actor)) {
            clocks.set(actor, { at, protected: false })
        }
        return []
    }
    const clock = previous ?? {
        at: Math.min(now, actor.lifeStartedAt),
        protected: hasAstralProtection(actor, world),
    }
    clocks.set(actor, clock)
    const events = clock.protected
        ? []
        : advanceUnprotectedSatiety(actor, clock, at, rescue)
    clearSongPeriods(actor)
    clock.at = at
    const state = bakedSatiety.get(actor)
    if (state !== undefined) {
        state.periods = state.periods.filter(({ until }) => until > at)
        state.poisonTimes = state.poisonTimes.filter((time) => time >= at)
    }
    if (actor.satietyReserveMs > 0) {
        return events
    }
    const death = starveCharacter(actor, now)
    const { text, textMessage } = authoredPhrase('combat.starved')
    return [...events, death, privateNoticeEvent(actor.id, text, textMessage)]
}

function advanceUnprotectedSatiety(
    actor: GameCharacter,
    clock: HungerClock,
    until: number,
    rescue: RescueMeal | undefined
): GameEventPayload[] {
    const events: GameEventPayload[] = []
    while (clock.at < until && actor.satietyReserveMs > 0) {
        const period = nextProtection(actor, clock.at)
        if (period !== undefined && period.from <= clock.at) {
            clock.at = Math.min(until, period.until)
            continue
        }
        const gapEnd = Math.min(until, period?.from ?? Infinity)
        const elapsed = gapEnd - clock.at
        const reserve = actor.satietyReserveMs
        if (reserve > elapsed) {
            actor.satietyReserveMs -= elapsed
            clock.at = gapEnd
            continue
        }
        if (rescue !== undefined) {
            const remaining = Math.min(pointMs(actor), reserve)
            clock.at += reserve - remaining
            actor.satietyReserveMs = remaining
            events.push(...rescue(clock.at))
            if (actor.satietyReserveMs > remaining) {
                continue
            }
        }
        actor.satietyReserveMs = 0
    }
    return events
}

export function refreshAstralSatiety(
    actor: GameCharacter,
    world: HungerWorld
): void {
    const clock = clocks.get(actor)
    if (clock !== undefined) {
        clock.protected = hasAstralProtection(actor, world)
    }
}

function canHunger(actor: GameCharacter): boolean {
    return (
        usesSatiety(actor) &&
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired')
    )
}

function hasAstralProtection(
    actor: GameCharacter,
    world: HungerWorld
): boolean {
    if (!canHunger(actor) || !hasStar(actor, ASTRAL_SATIETY_STAR)) {
        return false
    }
    const range = world.navigationFor(actor).grid.tileWidth * astralRangeTiles
    return world
        .charactersFor(actor)
        .some(
            (candidate) =>
                candidate.archetype === 'skeleton' &&
                candidate.creatureType === 'undead' &&
                candidate.alive &&
                candidate.trainingTarget === undefined &&
                !candidate.tags.has('offline') &&
                !candidate.tags.has('state.retired') &&
                candidate.locationId === actor.locationId &&
                distance(candidate.position, actor.position) <= range
        )
}

function nextProtection(actor: GameCharacter, at: number) {
    const baked = bakedSatiety.get(actor)?.periods.find((p) => p.until > at)
    const song = nextSongPeriod(actor, at)
    return song !== undefined && (baked === undefined || song.from < baked.from)
        ? song
        : baked
}
