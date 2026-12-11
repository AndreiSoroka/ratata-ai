import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { canTargetByFaction } from './factions'
import { distance } from './math'
import { findVisibleTarget } from './queries'
import type { GameRoom } from './room'
import { WORKER_REQUEST_RADIUS } from './workerRequestData'

export function visibleNonSkeletonWorkThreat(
    worker: GameCharacter,
    room: GameRoom,
    now: number
): GameCharacter | undefined {
    const nearest = room.findVisibleTarget(worker, WORKER_REQUEST_RADIUS, now)
    if (nearest?.archetype !== 'skeleton') {
        return nearest
    }
    return findVisibleTarget(
        room
            .charactersFor(worker)
            .filter(({ archetype }) => archetype !== 'skeleton'),
        room.navigationFor(worker),
        worker,
        WORKER_REQUEST_RADIUS,
        now
    )
}

export function unsafeWorkPoint(
    worker: GameCharacter,
    point: { locationId: string; position: { x: number; y: number } },
    characters: ReadonlyMap<string, GameCharacter>,
    room: GameRoom,
    now: number
): boolean {
    const navigation = room.navigationFor(point)
    return [...characters.values()].some(
        (target) =>
            isWorkThreat(worker, target, point.locationId, now) &&
            distance(point.position, target.position) <=
                WORKER_REQUEST_RADIUS &&
            navigation.hasLineOfSight(point.position, target.position)
    )
}

export function unsafeWorkRoute(
    worker: GameCharacter,
    room: GameRoom,
    now: number,
    waypoints: readonly Vector2[],
    retreating = false
): boolean {
    const navigation = room.navigationFor(worker)
    return room.charactersFor(worker).some((target) => {
        if (!isWorkThreat(worker, target, worker.locationId, now)) {
            return false
        }
        let from = worker.position
        const unsafe = (point: Vector2) =>
            distance(point, target.position) <= WORKER_REQUEST_RADIUS &&
            navigation.hasLineOfSight(point, target.position)
        return waypoints.some((to) => {
            const closest = closestRoutePoint(from, to, target.position)
            const movingAway =
                retreating &&
                unsafe(from) &&
                distance(closest, from) < 0.01 &&
                distance(to, target.position) > distance(from, target.position)
            from = to
            return !movingAway && (unsafe(closest) || unsafe(to))
        })
    })
}

function isWorkThreat(
    worker: GameCharacter,
    target: GameCharacter,
    locationId: string,
    now: number
): boolean {
    return (
        target.alive &&
        target.trainingTarget === undefined &&
        !target.tags.has('offline') &&
        target.locationId === locationId &&
        canTargetByFaction(worker, target, now)
    )
}

function closestRoutePoint(
    from: Vector2,
    to: Vector2,
    point: Vector2
): Vector2 {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const lengthSquared = dx * dx + dy * dy
    if (lengthSquared === 0) {
        return from
    }
    const fraction = Math.max(
        0,
        Math.min(
            1,
            ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared
        )
    )
    return { x: from.x + fraction * dx, y: from.y + fraction * dy }
}

export function atClerk(
    actor: GameCharacter,
    clerkId: string,
    room: GameRoom
): boolean {
    const clerk = room.getCharacter(clerkId)
    return (
        clerk?.alive === true &&
        !clerk.tags.has('state.retired') &&
        actor.locationId === clerk.locationId &&
        distance(actor.position, clerk.position) <= 64 &&
        room.navigationFor(actor).hasLineOfSight(actor.position, clerk.position)
    )
}
