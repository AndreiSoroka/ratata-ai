import {
    interactionApproachPoints,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { liveSpacingPeer } from './characterSpacing'
import { residentWellVisitRules } from './cityResidents'
import { stationaryNpc } from './companionProfiles'
import type { CharacterController } from './controllers'
import { findActorPath } from './doorNavigation'
import { isNpcIdle } from './idleNpcSpacing'
import { distance } from './math'
import type { NavigationService } from './navigation'
import type { GameRoom } from './room'
import {
    clearWellPath,
    setWellPath,
    WellPostReturns,
    type WellRoute,
} from './wellPostReturns'
import { canVisitWell } from './wellVisitEligibility'
import type { WorldObjectDefinition } from './worldObjectData'
import { worldObjectCenter } from './worldObjectGeometry'
import {
    canInteractWithWorldObject,
    withinWorldObjectReach,
} from './worldObjectReach'

const retrySearchMs = 2_000
const approachMargin = 12

const visitsByRoom = new WeakMap<GameRoom, RoomWellVisits>()

export function wellVisitsFor(room: GameRoom): RoomWellVisits {
    const existing = visitsByRoom.get(room)
    if (existing !== undefined) {
        return existing
    }
    const visits = new RoomWellVisits(room)
    visitsByRoom.set(room, visits)
    return visits
}

export function forgetWellVisits(room: GameRoom): void {
    visitsByRoom.get(room)?.stop()
    visitsByRoom.delete(room)
}

interface WellVisit extends WellRoute {
    actor: GameCharacter
    well: WorldObjectDefinition
    deathSequence: number
    deadline: number
    returnToPost: boolean
}

class RoomWellVisits {
    private nextVisitAt: number | undefined
    private visit: WellVisit | undefined
    private readonly returns: WellPostReturns
    private readonly lastAttemptAt = new WeakMap<GameCharacter, number>()
    private readonly residentReadyAt = new WeakMap<GameCharacter, number>()
    private readonly candidates = new Map<GameCharacter, CharacterController>()
    private advancedVisit = false

    public constructor(private readonly room: GameRoom) {
        this.returns = new WellPostReturns(room)
    }

    public controls(actor: GameCharacter): boolean {
        return this.visit?.actor === actor || this.returns.ownsPath(actor)
    }

    public advance(
        actor: GameCharacter,
        controller: CharacterController,
        now: number
    ): boolean {
        const visit = this.visit
        if (visit?.actor === actor) {
            this.advancedVisit = true
            return this.advanceVisit(visit, controller, now)
        }
        const returning = this.returns.advance(actor, now)
        if (returning !== undefined) {
            return returning
        }
        if (
            visit === undefined &&
            now >= (this.nextVisitAt ?? 0) &&
            this.canStart(actor, controller, now)
        ) {
            this.candidates.set(actor, controller)
        }
        return false
    }

    public finishTick(now: number): GameCharacter | undefined {
        const visit = this.visit
        if (visit !== undefined && !this.advancedVisit) {
            this.releaseVisit(visit, now)
        }
        this.returns.finishTick()
        this.admitVisitor(now)
        this.candidates.clear()
        this.advancedVisit = false
        return this.visit?.actor
    }

    public stop(): void {
        const visit = this.visit
        if (visit !== undefined) {
            clearWellPath(visit.actor, visit)
        }
        this.returns.stop()
        this.visit = undefined
        this.candidates.clear()
        this.advancedVisit = false
        this.nextVisitAt = undefined
    }

    private admitVisitor(now: number): void {
        if (this.visit !== undefined || now < (this.nextVisitAt ?? 0)) {
            return
        }
        const candidates = [...this.candidates].filter(([actor, controller]) =>
            this.canStart(actor, controller, now)
        )
        if (this.nextVisitAt === undefined) {
            if (candidates.length > 0) {
                this.nextVisitAt =
                    now + delay(residentWellVisitRules.cityDelayMinutes)
            }
            return
        }
        candidates.sort(([first], [second]) => {
            const delta =
                (this.lastAttemptAt.get(first) ?? 0) -
                (this.lastAttemptAt.get(second) ?? 0)
            return delta === 0 ? first.id.localeCompare(second.id) : delta
        })
        for (const [actor] of candidates) {
            if (this.beginVisit(actor, now)) {
                return
            }
        }
        this.nextVisitAt = now + retrySearchMs
    }

    private beginVisit(actor: GameCharacter, now: number): boolean {
        const well = this.room
            .adventureForWorkers()
            .plotEnvironment.objects.well(actor.locationId)
        if (well === undefined) {
            return false
        }
        const navigation = this.room.navigationFor(actor)
        if (this.occupied(actor, well, navigation)) {
            return false
        }
        this.lastAttemptAt.set(actor, now)
        const path = approachWell(actor, well, navigation)
        if (path === undefined) {
            return false
        }
        const visit: WellVisit = {
            actor,
            well,
            deathSequence: actor.deathSequence,
            deadline: now + residentWellVisitRules.timeoutMs,
            path: undefined,
            returnToPost:
                stationaryNpc(actor.id) && !this.room.scenarios.busy(actor.id),
        }
        if (path.length > 0 && !setWellPath(actor, visit, path)) {
            return false
        }
        this.visit = visit
        return true
    }

    private advanceVisit(
        visit: WellVisit,
        controller: CharacterController,
        now: number
    ): boolean {
        const { actor, well } = visit
        if (
            actor.locationId !== well.locationId ||
            actor.deathSequence !== visit.deathSequence ||
            now >= visit.deadline ||
            !canVisitWell(this.room, actor, controller, now)
        ) {
            this.releaseVisit(visit, now)
            return false
        }
        if (actor.hasPath() && actor.path === visit.path) {
            return true
        }
        const navigation = this.room.navigationFor(actor)
        if (
            !reachedWellDestination(actor, visit) ||
            !canInteractWithWorldObject(actor, well, navigation, now) ||
            this.occupied(actor, well, navigation)
        ) {
            this.releaseVisit(visit, now)
            return false
        }
        const center = worldObjectCenter(well.bounds)
        actor.updateFacing({
            x: center.x - actor.position.x,
            y: center.y - actor.position.y,
        })
        const { events } = this.room.requestAdventure(
            actor,
            { type: 'world_interact', objectId: well.id },
            now
        )
        this.room.publishEvents(events)
        if (events.some(({ kind }) => kind === 'water_drink')) {
            this.residentReadyAt.set(
                actor,
                now + delay(residentWellVisitRules.residentDelayMinutes)
            )
        }
        this.releaseVisit(visit, now)
        return true
    }

    private releaseVisit(visit: WellVisit, now: number): void {
        const { actor } = visit
        clearWellPath(actor, visit)
        this.visit = undefined
        this.nextVisitAt = now + delay(residentWellVisitRules.cityDelayMinutes)
        if (visit.returnToPost) {
            this.returns.start(actor, visit.deathSequence, now)
        }
    }

    private canStart(
        actor: GameCharacter,
        controller: CharacterController,
        now: number
    ) {
        return (
            now >= (this.residentReadyAt.get(actor) ?? 0) &&
            isNpcIdle(actor, now) &&
            !this.room.scenarios.busy(actor.id, true) &&
            canVisitWell(this.room, actor, controller, now)
        )
    }

    private occupied(
        actor: GameCharacter,
        well: WorldObjectDefinition,
        navigation: NavigationService
    ) {
        return this.room
            .charactersFor(actor)
            .some(
                (other) =>
                    liveSpacingPeer(actor, other) &&
                    withinWorldObjectReach(other.position, well, navigation)
            )
    }
}

function delay([min, max]: readonly [number, number]): number {
    return Math.round((min + Math.random() * (max - min)) * 60_000)
}

function reachedWellDestination(
    actor: GameCharacter,
    visit: WellVisit
): boolean {
    const destination = visit.path?.at(-1)
    return (
        !actor.hasPath() &&
        (destination === undefined ||
            distance(actor.position, destination) <= 1)
    )
}

function approachWell(
    actor: GameCharacter,
    well: WorldObjectDefinition,
    navigation: NavigationService
): Vector2[] | undefined {
    if (withinWorldObjectReach(actor.position, well, navigation)) {
        return []
    }
    for (const point of interactionApproachPoints(
        actor.position,
        well.interactionAreas ?? [well.bounds],
        approachMargin
    )) {
        if (!withinWorldObjectReach(point, well, navigation)) {
            continue
        }
        const path = findActorPath(navigation, actor, point)
        if (path.length > 0) {
            return path
        }
    }
    return undefined
}
