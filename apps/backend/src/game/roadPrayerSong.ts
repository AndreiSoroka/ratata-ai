import type { GameCharacter } from './character'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { canPerceivePrayerCaster } from './prayerAuras'

export function activeSong(source: GameCharacter, now: number, since: number) {
    const cast = source.abilities.casting
    return cast?.mode === 'prayer' &&
        cast.road !== undefined &&
        cast.startedAt <= now &&
        cast.completesAt > since &&
        cast.locationId === source.locationId &&
        source.alive &&
        !source.tags.has('offline') &&
        !source.tags.has('state.retired') &&
        source.stunUntil <= now
        ? { ...cast, road: cast.road }
        : undefined
}

export function insideSong(
    source: GameCharacter,
    target: GameCharacter,
    radius: number,
    navigation: NavigationService,
    now: number
): boolean {
    return (
        source.locationId === target.locationId &&
        target.alive &&
        target.trainingTarget === undefined &&
        !target.tags.has('offline') &&
        !target.tags.has('state.retired') &&
        distance(source.position, target.position) <= radius &&
        (source.id === target.id ||
            (canPerceivePrayerCaster(source, target, now) &&
                navigation.hasLineOfSight(source.position, target.position)))
    )
}
