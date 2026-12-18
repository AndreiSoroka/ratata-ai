import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { findAttackApproachPath } from './characterSpacing'
import {
    availableCityGuard,
    CityGuardSightings,
    guardApproach,
    guardHearingRange,
    reportedSkeleton,
} from './cityGuardSight'
import { buildingName } from './citySafetyReports'
import { sayToListener } from './citySafetySpeech'
import { isTargetInAttackRange } from './combat'
import { available } from './crimeRules'
import { findActorPath } from './doorNavigation'
import type { MapBuildingDefinition } from './mapBuildings'
import { distance } from './math'
import type { GameRoom } from './room'
import { canConverseWithNpc } from './socialSpeech'

const visitTimeoutMs = 90_000
const reportRepeatMs = 60_000
const searchMs = 3_000
const arrivalRange = 16
const interiorArrivalRange = 4
type GuardRoom = Pick<
    GameRoom,
    'charactersFor' | 'navigationFor' | 'publishEvents' | 'requestAttack'
>

interface Investigation {
    coordinator: GameCharacter
    guard: GameCharacter
    guardDeath: number
    coordinatorDeath: number
    cityId: string
    place: MapBuildingDefinition
    point: Vector2
    phase: 'report' | 'check' | 'return'
    deadline: number
    onDelivery: (delivered: boolean) => void
    arrivedAt?: number
    path?: Vector2[]
}

export class CityGuardInvestigation {
    public readonly sightings: CityGuardSightings
    private readonly deliveredPlaces = new Map<string, number>()
    private active: Investigation | undefined

    public constructor(private readonly room: GuardRoom) {
        this.sightings = new CityGuardSightings(room)
    }

    public checkReport(
        coordinator: GameCharacter,
        place: MapBuildingDefinition,
        now: number
    ): GameCharacter | 'busy' | 'duplicate' | 'unavailable' {
        const cityId = coordinator.locationId
        if (this.active !== undefined) {
            return 'busy'
        }
        if ((this.deliveredPlaces.get(`${cityId}:${place.id}`) ?? 0) > now) {
            return 'duplicate'
        }
        const guard = this.room
            .charactersFor(coordinator)
            .find(availableCityGuard)
        return guard ?? 'unavailable'
    }

    public start(
        coordinator: GameCharacter,
        place: MapBuildingDefinition,
        point: Vector2,
        now: number,
        onDelivery: Investigation['onDelivery']
    ): 'scheduled' | 'busy' | 'duplicate' | 'unavailable' {
        const guard = this.checkReport(coordinator, place, now)
        if (typeof guard === 'string') {
            return guard
        }
        this.active = {
            coordinator,
            guard,
            guardDeath: guard.deathSequence,
            coordinatorDeath: coordinator.deathSequence,
            cityId: coordinator.locationId,
            place,
            point,
            phase: 'report',
            deadline: now + visitTimeoutMs,
            onDelivery,
        }
        return 'scheduled'
    }

    public reporting(actor: GameCharacter): boolean {
        return (
            this.active?.phase === 'report' && this.active.coordinator === actor
        )
    }

    public update(now: number): void {
        const check = this.active
        if (check === undefined) {
            return
        }
        if (
            !availableCityGuard(check.guard) ||
            check.guard.deathSequence !== check.guardDeath ||
            check.guard.locationId !== check.cityId ||
            (check.phase === 'report' &&
                (!available(check.coordinator) ||
                    check.coordinator.deathSequence !==
                        check.coordinatorDeath ||
                    check.coordinator.locationId !== check.cityId))
        ) {
            this.finish(check)
        } else if (now >= check.deadline) {
            if (check.phase === 'check') {
                this.returnToPost(check, now)
            } else {
                this.finish(check)
            }
        }
    }

    public advance(actor: GameCharacter, now: number): boolean {
        const check = this.active
        if (
            check === undefined ||
            !this.handles(actor) ||
            actor.soul.controlSource !== 'script'
        ) {
            return false
        }
        if (actor.stunUntil > now || actor.isActionLocked(now)) {
            return true
        }
        if (check.phase === 'report') {
            this.deliver(check, now)
        } else if (check.phase === 'check') {
            this.inspect(check, now)
        } else if (this.go(check, actor, actor.spawnPosition) !== 'walking') {
            this.finish(check)
        }
        return true
    }

    public handles(actor: GameCharacter): boolean {
        const check = this.active
        return (
            check !== undefined &&
            actor ===
                (check.phase === 'report' ? check.coordinator : check.guard)
        )
    }

    private deliver(check: Investigation, now: number): void {
        const { coordinator, guard, place } = check
        const navigation = this.room.navigationFor(coordinator)
        if (
            canConverseWithNpc(
                coordinator,
                guard,
                navigation,
                now,
                guardHearingRange
            )
        ) {
            sayToListener(
                this.room,
                coordinator,
                guard,
                `Путник сообщил о скелете. Ориентир — ${buildingName(place, 'ru')}. Я его не видела. Проверь, пожалуйста.`
            )
            this.clearPath(check)
            this.deliveredPlaces.set(
                `${check.cityId}:${place.id}`,
                now + reportRepeatMs
            )
            check.phase = 'check'
            check.onDelivery(true)
            check.deadline = now + visitTimeoutMs
            return
        }
        const approach = guardApproach(
            this.room,
            coordinator,
            guard,
            now,
            check.path
        )
        if (approach.kind === 'approaching') {
            this.setPath(check, coordinator, approach.path)
        }
        if (approach.kind === 'unavailable') {
            this.finish(check)
        }
    }

    private inspect(check: Investigation, now: number): void {
        const { guard, place, point } = check
        const navigation = this.room.navigationFor(guard)
        const target = reportedSkeleton(this.room, guard, point, now)
        if (target !== undefined) {
            this.sightings.record(guard, target, now, place)
            if (
                isTargetInAttackRange(guard, target, navigation.grid.tileWidth)
            ) {
                this.clearPath(check)
                guard.updateFacing({
                    x: target.position.x - guard.position.x,
                    y: target.position.y - guard.position.y,
                })
                this.room.requestAttack(guard, now, target.id)
            } else if (!guard.hasPath()) {
                this.setPath(
                    check,
                    guard,
                    findAttackApproachPath(guard, target, navigation)
                )
            }
            return
        }
        this.sightings.clearSeenDeath(guard, now)
        const interior = point === place.interior
        const arrival = this.go(
            check,
            guard,
            point,
            interior ? interiorArrivalRange : arrivalRange
        )
        if (arrival === 'unreachable') {
            this.returnToPost(check, now)
            return
        }
        if (arrival === 'arrived') {
            check.arrivedAt ??= now
        } else {
            delete check.arrivedAt
        }
        if (now - (check.arrivedAt ?? now) < searchMs) {
            return
        }
        if (interior) {
            this.returnToPost(check, now)
        } else {
            check.point = place.interior
            delete check.arrivedAt
        }
    }

    private returnToPost(check: Investigation, now: number): void {
        this.clearPath(check)
        check.phase = 'return'
        check.deadline = now + visitTimeoutMs
    }

    private go(
        check: Investigation,
        actor: GameCharacter,
        point: Vector2,
        range = arrivalRange
    ): 'arrived' | 'walking' | 'unreachable' {
        if (distance(actor.position, point) <= range) {
            this.clearPath(check)
            return 'arrived'
        }
        if (
            actor.path === check.path &&
            actor.hasPath() &&
            distance(actor.path.at(-1) ?? actor.position, point) <= range
        ) {
            return 'walking'
        }
        const path = findActorPath(this.room.navigationFor(actor), actor, point)
        if (path.length === 0) {
            return 'unreachable'
        }
        this.setPath(check, actor, path)
        return 'walking'
    }

    private setPath(
        check: Investigation,
        actor: GameCharacter,
        path: Vector2[]
    ): void {
        actor.setPath(path)
        if (actor.path === path) {
            check.path = path
        }
    }

    private clearPath(check: Investigation): void {
        const actor = check.phase === 'report' ? check.coordinator : check.guard
        if (
            actor.path === check.path &&
            actor.soul.controlSource === 'script'
        ) {
            actor.clearPath()
        }
        delete check.path
    }

    private finish(check: Investigation): void {
        this.clearPath(check)
        this.active = undefined
        if (check.phase === 'report') {
            check.onDelivery(false)
        }
    }
}
