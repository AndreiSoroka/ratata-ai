import {
    containerBounds,
    distanceToInteractionAreas,
    encounterDifficulty,
    POND_SLIME_POLICY,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { onCharacterDeath } from './characterDeathObservers'
import { distance } from './math'
import type { MovementLeg } from './movement'
import {
    type CharacterRegistrationEnvironment,
    registerRoomCharacter,
} from './roomCharacterRegistration'
import { createSlimeAt } from './spawns'
import type { LocationState, WorldLocations } from './worldLocations'
import type { WorldObjectDefinition } from './worldObjectData'
import type { WorldObjects } from './worldObjects'
import { applyEncounterDifficulty } from './worldSpawns'

type Registration = CharacterRegistrationEnvironment & {
    onRegistered: () => void
}

interface Pond {
    id: string
    areas: WorldObjectBounds[]
    shores: Vector2[]
    visitors: WeakSet<GameCharacter>
    occupied: boolean
    safeUntil: number
}

export function bindPondSlimes(
    world: WorldLocations,
    objects: WorldObjects,
    environment: Registration,
    random: () => number = Math.random
): void {
    for (const location of world.locations.values()) {
        const { description, navigation } = location
        if (
            description.dungeonId !== undefined ||
            (navigation.grid.encounters?.slimeHabitats.length ?? 0) === 0
        ) {
            continue
        }
        const ponds = objects.ponds(description.id)
        if (ponds.length > 0) {
            location.pondSlimes = new PondSlimes(
                location,
                ponds,
                environment,
                random
            )
        }
    }
    objects.onPondDrink = (actor, id, now) =>
        world.get(actor.locationId).pondSlimes?.drink(actor, id, now)
}

/** The water tile attached to a shore must belong to the exact drinking footprint. */
export function pondShores(
    location: LocationState,
    pond: WorldObjectDefinition
): Vector2[] {
    const areas = pond.interactionAreas ?? [pond.bounds]
    return (location.navigation.grid.encounters?.slimeHabitats ?? [])
        .filter(({ water }) => distanceToInteractionAreas(water, areas) === 0)
        .map(({ x, y }) => ({ x, y }))
}

export class PondSlimes {
    private readonly ponds: Pond[]
    private readonly capacity: number
    private sequence = 0

    public constructor(
        private readonly location: LocationState,
        definitions: readonly WorldObjectDefinition[],
        private readonly environment: Registration,
        private readonly random: () => number
    ) {
        this.capacity = Math.floor(
            encounterDifficulty(location.description.dangerLevel).enemyCount / 2
        )
        this.ponds = definitions.map((pond) => ({
            id: pond.id,
            areas: pond.interactionAreas ?? [pond.bounds],
            shores: pondShores(location, pond),
            visitors: new WeakSet<GameCharacter>(),
            occupied: false,
            safeUntil: 0,
        }))
    }

    /** Only collision-resolved movement legs are observed, never an idle tick or a map arrival. */
    public movementFor(actor: GameCharacter, now: number) {
        if (actor.creatureType === 'beast') {
            return undefined
        }
        return ({ from, to }: MovementLeg) => {
            if (!actor.alive || actor.tags.has('offline')) {
                return
            }
            for (const pond of this.ponds) {
                if (enteredShore(pond, actor, from, to)) {
                    this.trySpawn(
                        pond,
                        to,
                        POND_SLIME_POLICY.approachChance,
                        now
                    )
                }
            }
        }
    }

    public drink(actor: GameCharacter, id: string, now: number): void {
        const pond = this.ponds.find((candidate) => candidate.id === id)
        if (pond !== undefined) {
            this.trySpawn(
                pond,
                actor.position,
                POND_SLIME_POLICY.drinkChance,
                now
            )
        }
    }

    private trySpawn(
        pond: Pond,
        origin: Vector2,
        chance: number,
        now: number
    ): void {
        if (
            pond.occupied ||
            now < pond.safeUntil ||
            this.ponds.filter((other) => other.occupied).length >=
                this.capacity ||
            this.random() >= chance
        ) {
            return
        }
        const { navigation, description } = this.location
        const tile = freeShore(
            this.location,
            pond.shores,
            origin,
            this.environment.characters,
            now
        )
        if (tile === undefined) {
            return
        }
        const spawn = createSlimeAt(
            navigation,
            tile,
            `_pond_${description.id}_${String(++this.sequence)}`,
            {
                mortal: true,
                revivable: false,
                respawnPolicy: 'none',
            }
        )
        const { character } = spawn
        character.lifeStartedAt = now
        character.animationStartedAt = now
        applyEncounterDifficulty(character, description)
        if (registerRoomCharacter(spawn, this.environment, description.id)) {
            pond.occupied = true
            // A fleeing slime still belongs to this pond if it dies across a map boundary.
            onCharacterDeath(character, (at) => {
                pond.occupied = false
                pond.safeUntil = at + POND_SLIME_POLICY.restMs
            })
            this.environment.onRegistered()
        }
    }
}

function enteredShore(
    pond: Pond,
    actor: GameCharacter,
    from: Vector2,
    to: Vector2
): boolean {
    const { approachRadius, resetRadius } = POND_SLIME_POLICY
    const end = distanceToInteractionAreas(to, pond.areas)
    if (end > resetRadius) {
        pond.visitors.delete(actor)
        return false
    }
    const start = distanceToInteractionAreas(from, pond.areas)
    if (start > resetRadius) {
        pond.visitors.delete(actor)
    }
    if (start <= approachRadius) {
        pond.visitors.add(actor)
    }
    if (end > approachRadius || pond.visitors.has(actor)) {
        return false
    }
    // An unsuccessful or suppressed attempt also consumes this approach.
    pond.visitors.add(actor)
    return true
}

function freeShore(
    { description, navigation, inventory }: LocationState,
    shores: readonly Vector2[],
    origin: Vector2,
    characters: ReadonlyMap<string, GameCharacter>,
    now: number
): Vector2 | undefined {
    const actors = [...characters.values()].filter(
        (actor) =>
            actor.alive &&
            actor.locationId === description.id &&
            !actor.tags.has('offline')
    )
    const containers = inventory
        .snapshotChests(now)
        .map(({ bounds, position }) => bounds ?? containerBounds(position))
    return shores
        .filter(
            (point) =>
                !navigation.isSolidTile(navigation.worldToTile(point)) &&
                actors.every(
                    (actor) => distance(actor.position, point) >= 24
                ) &&
                distanceToInteractionAreas(point, containers) >= 8
        )
        .sort((a, b) => distance(origin, a) - distance(origin, b))[0]
}
