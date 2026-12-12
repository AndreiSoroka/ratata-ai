import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { available } from './crimeRules'
import { findActorPath } from './doorNavigation'
import { distance } from './math'
import type { GameRoom } from './room'
import { canTakeRoutineBreak } from './wellVisitEligibility'

const postArrivalRange = 8
const postRouteTimeoutMs = 45_000
const retrySearchMs = 2_000

export interface WellRoute {
    path: Vector2[] | undefined
}

interface WellReturn extends WellRoute {
    deathSequence: number
    attemptUntil: number
    retryAt: number
    advanced: boolean
}

export function clearWellPath(actor: GameCharacter, route: WellRoute): void {
    if (actor.path === route.path) {
        actor.clearPath()
    }
    route.path = undefined
}

export function setWellPath(
    actor: GameCharacter,
    route: WellRoute,
    path: Vector2[]
): boolean {
    actor.setPath(path)
    if (actor.path !== path) {
        return false
    }
    route.path = path
    return true
}

/** A visit releases the well immediately. A resident may still owe their post a return. */
export class WellPostReturns {
    private readonly routes = new Map<GameCharacter, WellReturn>()

    public constructor(private readonly room: GameRoom) {}

    public start(
        actor: GameCharacter,
        deathSequence: number,
        now: number
    ): void {
        if (
            this.valid(actor, deathSequence) &&
            distance(actor.position, actor.spawnPosition) > postArrivalRange
        ) {
            this.routes.set(actor, {
                deathSequence,
                path: undefined,
                attemptUntil: 0,
                retryAt: now,
                advanced: false,
            })
        }
    }

    public ownsPath(actor: GameCharacter): boolean {
        return this.routes.get(actor)?.path === actor.path
    }

    public advance(actor: GameCharacter, now: number): boolean | undefined {
        const returning = this.routes.get(actor)
        if (returning === undefined) {
            return undefined
        }
        returning.advanced = true
        if (
            !this.valid(actor, returning.deathSequence) ||
            distance(actor.position, actor.spawnPosition) <= postArrivalRange
        ) {
            clearWellPath(actor, returning)
            this.routes.delete(actor)
            return false
        }
        if (!canTakeRoutineBreak(this.room, actor, now)) {
            clearWellPath(actor, returning)
            return false
        }
        if (actor.hasPath()) {
            if (actor.path !== returning.path) {
                return false
            }
            if (now < returning.attemptUntil) {
                return true
            }
            clearWellPath(actor, returning)
            returning.retryAt = now + retrySearchMs
        }
        if (now < returning.retryAt) {
            return false
        }
        const path = findActorPath(
            this.room.navigationFor(actor),
            actor,
            actor.spawnPosition
        )
        if (path.length === 0 || !setWellPath(actor, returning, path)) {
            returning.retryAt = now + retrySearchMs
            return false
        }
        returning.attemptUntil = now + postRouteTimeoutMs
        return true
    }

    public finishTick(): void {
        for (const [actor, returning] of this.routes) {
            if (!returning.advanced) {
                clearWellPath(actor, returning)
                if (!this.valid(actor, returning.deathSequence)) {
                    this.routes.delete(actor)
                }
            }
            returning.advanced = false
        }
    }

    public stop(): void {
        for (const [actor, returning] of this.routes) {
            clearWellPath(actor, returning)
        }
        this.routes.clear()
    }

    private valid(actor: GameCharacter, deathSequence: number): boolean {
        return (
            available(actor) &&
            actor.deathSequence === deathSequence &&
            actor.locationId === actor.spawnLocationId &&
            this.room.getCharacter(actor.id) === actor
        )
    }
}
