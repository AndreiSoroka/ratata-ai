import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { availableCityGuard } from './cityGuardSight'
import { canWitnessCombatant } from './combatWitnesses'
import { findActorPath } from './doorNavigation'
import { distance } from './math'
import type { NavigationService } from './navigation'
import type { GameRoom } from './room'

/** Outside the observer's sight, callers supply only the guard's known post. */
export function nearestReachableGuard(
    reporter: GameCharacter,
    navigation: NavigationService,
    candidates: readonly GameCharacter[],
    knownPoint: (guard: GameCharacter) => Vector2
): GameCharacter | undefined {
    let nearest: GameCharacter | undefined
    let bestDistance = Infinity
    for (const guard of candidates) {
        const path = findActorPath(navigation, reporter, knownPoint(guard))
        if (path.length === 0) {
            continue
        }
        let travel = 0
        let previous = reporter.position
        for (const point of path) {
            travel += distance(previous, point)
            previous = point
        }
        if (
            travel < bestDistance ||
            (travel === bestDistance &&
                nearest !== undefined &&
                guard.id < nearest.id)
        ) {
            nearest = guard
            bestDistance = travel
        }
    }
    return nearest
}

export function guardForCityWarning(
    reporter: GameCharacter,
    room: Pick<GameRoom, 'navigationFor' | 'charactersFor'>,
    now: number
): GameCharacter | undefined {
    const navigation = room.navigationFor(reporter)
    return nearestReachableGuard(
        reporter,
        navigation,
        room.charactersFor(reporter).filter(availableCityGuard),
        (guard) =>
            canWitnessCombatant(reporter, guard, navigation, 160, now)
                ? guard.position
                : guard.spawnPosition
    )
}
