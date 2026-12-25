import {
    type GameEventPayload,
    MASTERY_REWARDS,
    type PrayerIntent,
    ROAD_PRAYER_RULES,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import type { RoadPrayerCastState } from './abilityState'
import type { GameCharacter } from './character'
import type { EnergyRecoveryRate } from './characterRecovery'
import { effectiveMaxEnergy } from './effectiveResources'
import { canTargetByFaction } from './factions'
import type { NavigationService } from './navigation'
import { restoreEnergy } from './resourcePractice'
import { activeSong, insideSong } from './roadPrayerSong'

interface RecoverySong {
    source: GameCharacter
    cast: NonNullable<ReturnType<typeof activeSong>>
    until: number
    durationMs: number
}

function songReaches(
    source: GameCharacter,
    target: GameCharacter,
    radius: number,
    navigation: NavigationService,
    now: number
): boolean {
    return (
        insideSong(source, target, radius, navigation, now) &&
        !canTargetByFaction(source, target, now) &&
        !canTargetByFaction(target, source, now)
    )
}

export function roadSongCanHelp(
    source: GameCharacter,
    context: AbilityContext,
    radius: number,
    { includeCaster = true }: { includeCaster?: boolean } = {}
): boolean {
    const needsSong = (target: GameCharacter) =>
        target.energy < effectiveMaxEnergy(target) &&
        songReaches(source, target, radius, context.navigation, context.now)
    return (
        (includeCaster && needsSong(source)) ||
        context.characters.some(
            (target) => target.id !== source.id && needsSong(target)
        )
    )
}

export function hasRoadPrayerRecovery(
    target: GameCharacter,
    navigation: NavigationService | undefined,
    now: number
): boolean {
    if (navigation === undefined) {
        return false
    }
    for (const source of target.prayerAuraEnvironment?.characters() ?? [
        target,
    ]) {
        const cast = activeSong(source, now, now)
        if (
            cast !== undefined &&
            songReaches(
                source,
                target,
                cast.road.recoveryRadius,
                navigation,
                now
            )
        ) {
            return true
        }
    }
    return false
}

/** Collect movement's recovery rates only for ticks that can have an active song. */
export function trackRoadPrayerRecovery(
    characters: Iterable<GameCharacter>,
    onEvents: (events: GameEventPayload[]) => void
) {
    const sources: GameCharacter[] = []
    for (const character of characters) {
        if (character.abilities.casting?.abilityId === 'pray_road') {
            sources.push(character)
        }
    }
    if (sources.length === 0) {
        return undefined
    }
    const energyRates = new Map<GameCharacter, EnergyRecoveryRate>()
    return {
        observe: (character: GameCharacter) => (rate: EnergyRecoveryRate) => {
            energyRates.set(character, rate)
        },
        apply: (
            navigationFor: (locationId: string) => NavigationService,
            now: number,
            deltaMs: number
        ) =>
            onEvents(
                applyRoadPrayerRecovery(
                    sources,
                    energyRates,
                    navigationFor,
                    now,
                    deltaMs
                )
            ),
    }
}

export function applyRoadPrayerRecovery(
    characters: Iterable<GameCharacter>,
    energyRates: ReadonlyMap<GameCharacter, EnergyRecoveryRate>,
    navigationFor: (locationId: string) => NavigationService,
    now: number,
    deltaMs: number
): GameEventPayload[] {
    const since = now - deltaMs
    const songs = [...characters].flatMap((source) => {
        const cast = activeSong(source, now, since)
        return cast === undefined
            ? []
            : [
                  {
                      source,
                      cast,
                      until: Math.min(now, cast.completesAt),
                      durationMs:
                          Math.min(now, cast.completesAt) -
                          Math.max(since, cast.startedAt),
                  },
              ]
    })
    if (songs.length === 0) {
        return []
    }
    const events: GameEventPayload[] = []
    for (const [target, rate] of energyRates) {
        if (
            target.energy >= effectiveMaxEnergy(target) ||
            rate(now, deltaMs) <= 0
        ) {
            continue
        }
        const song = songForRecovery(
            songs,
            target,
            navigationFor(target.locationId),
            now,
            rate
        )
        if (song === undefined) {
            continue
        }
        const recovery = restoreEnergy(target, song.amount, now)
        song.cast.road.usefulRecovery += recovery.useful
        events.push(...recovery.events)
    }
    return events
}

function songForRecovery(
    songs: readonly RecoverySong[],
    target: GameCharacter,
    navigation: NavigationService,
    now: number,
    rate: EnergyRecoveryRate
) {
    // A longer song can overlap more of the recovery pause and grant a smaller bonus.
    let song: { cast: RecoverySong['cast']; amount: number } | undefined
    for (const candidate of songs) {
        if (
            candidate.durationMs <= 0 ||
            !songReaches(
                candidate.source,
                target,
                candidate.cast.road.recoveryRadius,
                navigation,
                now
            )
        ) {
            continue
        }
        const amount =
            (rate(candidate.until, candidate.durationMs) *
                (ROAD_PRAYER_RULES.energyRegenMultiplier - 1) *
                candidate.durationMs) /
            1000
        if (amount <= 0) {
            continue
        }
        if (candidate.cast.targetId === target.id) {
            candidate.cast.road.restoredTarget = true
        }
        if (song === undefined || amount > song.amount) {
            song = { cast: candidate.cast, amount }
        }
    }
    return song
}

export function finishRoadPrayerRecovery(
    road: RoadPrayerCastState | undefined,
    actor: GameCharacter,
    intent: PrayerIntent,
    context: AbilityContext,
    answered: boolean,
    gaveEnergy: boolean
): number {
    if (road === undefined) {
        return 0
    }
    if (
        road.shoulder &&
        answered &&
        (road.restoredTarget || gaveEnergy) &&
        intent.mode === 'restore'
    ) {
        const target =
            intent.targetId === actor.id
                ? actor
                : context.characters.find(
                      (candidate) => candidate.id === intent.targetId
                  )
        if (target !== undefined) {
            target.movement.roadPrayerDashUntil =
                context.now + ROAD_PRAYER_RULES.dashDiscountDurationMs
        }
    }
    return road.usefulRecovery >= 1 ? MASTERY_REWARDS.resourceRecovery : 0
}
