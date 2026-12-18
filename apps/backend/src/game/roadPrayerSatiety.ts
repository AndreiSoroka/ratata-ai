import type { GameCharacter } from './character'
import type { NavigationService } from './navigation'
import { activeSong, insideSong } from './roadPrayerSong'

interface Period {
    from: number
    until: number
}

// Only the unconsumed portion of a simulation step. Never extend a channel
// into the next frame when it is interrupted between two hunger updates.
const protectedTimes = new WeakMap<GameCharacter, Period[]>()

function protects(
    source: GameCharacter,
    target: GameCharacter,
    radius: number,
    shared: boolean,
    navigation: NavigationService | undefined,
    now: number
) {
    return (
        target.creatureType !== 'undead' &&
        target.alive &&
        (source === target ||
            (shared &&
                navigation !== undefined &&
                insideSong(source, target, radius, navigation, now)))
    )
}

export function hasRoadSatiety(
    target: GameCharacter,
    navigation: NavigationService | undefined,
    now: number
): boolean {
    for (const source of target.prayerAuraEnvironment?.characters() ?? [
        target,
    ]) {
        const road = activeSong(source, now, now)?.road
        if (
            road?.satietyProtection !== undefined &&
            protects(
                source,
                target,
                road.recoveryRadius,
                road.satietyProtection === 'song',
                navigation,
                now
            )
        ) {
            return true
        }
    }
    return false
}

export function accrueRoadSatiety(source: GameCharacter, now: number): void {
    const cast = source.abilities.casting
    if (cast?.mode !== 'prayer' || cast.road?.satietyProtection === undefined) {
        return
    }
    const road = cast.road
    const from = road.satietyAccountedAt ?? cast.startedAt
    const until = Math.min(now, cast.completesAt)
    if (until <= from) {
        return
    }
    road.satietyAccountedAt = until
    if (!canSing(source, cast.locationId)) {
        return
    }
    const environment = source.prayerAuraEnvironment
    const navigation = environment?.navigationFor(source.locationId)
    recordPeriod(source, from, until)
    if (road.satietyProtection === 'song' && environment !== undefined) {
        shareSong(
            source,
            environment.characters(),
            navigation,
            road.recoveryRadius,
            from,
            until
        )
    }
}

function shareSong(
    source: GameCharacter,
    characters: Iterable<GameCharacter>,
    navigation: NavigationService | undefined,
    radius: number,
    from: number,
    until: number
) {
    for (const other of characters) {
        if (
            other !== source &&
            protects(source, other, radius, true, navigation, until)
        ) {
            recordPeriod(other, from, until)
        }
    }
}

function recordPeriod(target: GameCharacter, from: number, until: number) {
    if (
        target.creatureType === 'undead' ||
        target.trainingTarget !== undefined
    ) {
        return
    }
    const periods = protectedTimes.get(target) ?? []
    periods.push({ from, until })
    protectedTimes.set(target, periods)
}

export function accrueSongsBeforeMeal(actor: GameCharacter, now: number) {
    for (const source of actor.prayerAuraEnvironment?.characters() ?? [actor]) {
        accrueRoadSatiety(source, now)
    }
}

export function nextSongPeriod(
    target: GameCharacter,
    at: number
): Period | undefined {
    let next: Period | undefined
    for (const period of protectedTimes.get(target) ?? []) {
        if (
            period.until > at &&
            (next === undefined || period.from < next.from)
        ) {
            next = period
        }
    }
    return next
}

export function clearSongPeriods(actor: GameCharacter): void {
    protectedTimes.delete(actor)
}

function canSing(source: GameCharacter, locationId: string): boolean {
    return (
        locationId === source.locationId &&
        source.alive &&
        !source.tags.has('offline') &&
        !source.tags.has('state.retired')
    )
}
