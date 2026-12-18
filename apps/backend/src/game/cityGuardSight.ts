import { THEFT_RULES, type Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { findStandingApproach } from './characterSpacing'
import { canWitnessCombatant } from './combatWitnesses'
import { STATIONARY_COMPANION_SIGHT_RADIUS } from './companionAbilities'
import { available, cityGuard } from './crimeRules'
import { isPveOpponent } from './factions'
import {
    containsBuildingPoint,
    type MapBuildingDefinition,
} from './mapBuildings'
import { distance } from './math'
import type { GameRoom } from './room'
import { speechAvailable } from './socialSpeech'

type GuardWorld = Pick<GameRoom, 'charactersFor' | 'navigationFor'>
const sightRadius: number = THEFT_RULES.guardSightRadius
const sightingLifetimeMs = 120_000
export const guardHearingRange = 48

export function guardApproach(
    room: GuardWorld,
    coordinator: GameCharacter,
    guard: GameCharacter,
    now: number,
    path: Vector2[] | undefined
): ReturnType<typeof findStandingApproach> {
    const observed = canWitnessCombatant(
        coordinator,
        guard,
        room.navigationFor(coordinator),
        160,
        now
    )
    return findStandingApproach(
        coordinator,
        observed ? guard : guard.spawnPosition,
        room,
        guardHearingRange - 8,
        path === coordinator.path
    )
}

interface CityThreat {
    id: string
    target: GameCharacter
    place?: MapBuildingDefinition
    observedAt: number
}

export class CityGuardSightings {
    private readonly byCity = new Map<string, CityThreat>()

    public constructor(private readonly room: GuardWorld) {}

    public get(cityId: string): CityThreat | undefined {
        return this.byCity.get(cityId)
    }

    public recent(cityId: string, now: number): CityThreat | undefined {
        const threat = this.byCity.get(cityId)
        return threat !== undefined &&
            threat.observedAt <= now &&
            now - threat.observedAt < sightingLifetimeMs
            ? threat
            : undefined
    }

    public record(
        guard: GameCharacter,
        target: GameCharacter,
        now: number,
        place?: MapBuildingDefinition
    ): void {
        this.byCity.set(guard.locationId, {
            id: `threat:${target.id}:${String(target.deathSequence)}`,
            target,
            ...(place === undefined ? {} : { place }),
            observedAt: now,
        })
    }

    public observeAtPost(guard: GameCharacter, now: number): void {
        const radius = STATIONARY_COMPANION_SIGHT_RADIUS
        const target = reportedSkeleton(
            this.room,
            guard,
            guard.position,
            now,
            radius
        )
        if (target === undefined) {
            this.clearSeenDeath(guard, now, radius)
            return
        }
        const buildings = this.room.navigationFor(guard).grid.buildings ?? []
        this.record(
            guard,
            target,
            now,
            landmarksNear(buildings, target.position)
        )
    }

    public clearSeenDeath(
        guard: GameCharacter,
        now: number,
        radius = sightRadius
    ): void {
        const last = this.byCity.get(guard.locationId)
        if (
            last !== undefined &&
            !last.target.alive &&
            guardSees(this.room, guard, last.target, now, radius)
        ) {
            this.byCity.delete(guard.locationId)
        }
    }
}

function landmarksNear(
    buildings: readonly MapBuildingDefinition[],
    point: Vector2
): MapBuildingDefinition | undefined {
    return (
        buildings.find(({ bounds }) => containsBuildingPoint(bounds, point)) ??
        buildings
            .filter(({ entry }) => distance(entry, point) <= 32)
            .sort(
                (a, b) => distance(a.entry, point) - distance(b.entry, point)
            )[0]
    )
}

export function availableCityGuard(actor: GameCharacter): boolean {
    return (
        available(actor) &&
        cityGuard(actor) &&
        actor.soul.controlSource === 'script' &&
        speechAvailable(actor)
    )
}

export function reportedSkeleton(
    room: GuardWorld,
    guard: GameCharacter,
    point: Vector2,
    now: number,
    radius = sightRadius
): GameCharacter | undefined {
    return room
        .charactersFor(guard)
        .find(
            (actor) =>
                actor.archetype === 'skeleton' &&
                actor.trainingTarget === undefined &&
                available(actor) &&
                isPveOpponent(guard, actor) &&
                distance(point, actor.position) <= radius &&
                guardSees(room, guard, actor, now, radius)
        )
}

function guardSees(
    room: GuardWorld,
    guard: GameCharacter,
    actor: GameCharacter,
    now: number,
    radius: number
): boolean {
    return canWitnessCombatant(
        guard,
        actor,
        room.navigationFor(guard),
        radius,
        now
    )
}
