import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { onCharacterDeath } from './characterDeathObservers'
import {
    type CharacterRegistrationEnvironment,
    registerRoomCharacter,
} from './roomCharacterRegistration'
import {
    createWildAnimal,
    initialWolfCount,
    WILDLIFE_POLICY,
    type WildSpecies,
    wolfHabitat,
} from './wildlifeSpawns'
import type { LocationState, WorldLocations } from './worldLocations'

/** One deadline per home and species. Only a birth or a death draws another interval. */
class Population {
    public dueAt = Infinity
    private living = 0
    private sequence = 0

    public constructor(
        public readonly species: WildSpecies,
        private readonly capacity: number,
        private readonly random: () => number
    ) {}

    public initialize(residents: GameCharacter[], now: number): void {
        for (const actor of residents) {
            this.track(actor)
        }
        this.schedule(now)
    }

    private track(actor: GameCharacter): void {
        this.living++
        this.sequence++
        const unsubscribe = onCharacterDeath(actor, (at) => {
            unsubscribe()
            this.living--
            this.schedule(at)
        })
    }

    private schedule(now: number): void {
        if (this.living >= this.capacity) {
            this.dueAt = Infinity
            return
        }
        const { growthMs, arrivalMinMs, arrivalMaxMs } =
            WILDLIFE_POLICY[this.species]
        this.dueAt =
            now +
            (this.living >= 2
                ? growthMs
                : arrivalMinMs +
                  Math.floor(this.random() * (arrivalMaxMs - arrivalMinMs + 1)))
    }

    public advance(
        now: number,
        spawn: (sequence: number) => GameCharacter | undefined
    ): void {
        if (now < this.dueAt) {
            return
        }
        const arrival = spawn(this.sequence + 1)
        if (arrival === undefined) {
            this.dueAt = now + WILDLIFE_POLICY.retryMs
            return
        }
        this.track(arrival)
        this.schedule(now)
    }
}

interface Habitat {
    location: LocationState
    populations: Population[]
}

export class WildlifePopulations {
    private readonly habitats: Habitat[] = []

    public constructor(
        world: WorldLocations,
        private readonly registry: CharacterRegistrationEnvironment,
        now: number,
        random: () => number = Math.random,
        private readonly seed = 'authored-test-world'
    ) {
        for (const location of world.locations.values()) {
            const { description, navigation } = location
            if (
                description.dangerLevel <= 0 ||
                description.biome === 'dungeon' ||
                description.biome === 'city'
            ) {
                continue
            }
            const populations: Population[] = []
            const local = this.locals(description.id)
            if (wolfHabitat(navigation, description)) {
                const wolves = new Population(
                    'wolf',
                    initialWolfCount(description) +
                        WILDLIFE_POLICY.wolf.extraCapacity,
                    random
                )
                wolves.initialize(
                    local.filter((actor) => actor.archetype === 'wolf'),
                    now
                )
                populations.push(wolves)
            }
            const hares = new Population(
                'hare',
                WILDLIFE_POLICY.hare.capacity,
                random
            )
            const starters: GameCharacter[] = []
            const taken = this.occupied(location, local, now)
            for (let i = 1; i <= WILDLIFE_POLICY.hare.initial; i++) {
                const hare = this.spawn(location, 'hare', i, taken, now)
                if (hare === undefined) {
                    break
                }
                starters.push(hare)
            }
            hares.initialize(starters, now)
            populations.push(hares)
            this.habitats.push({ location, populations })
        }
    }

    public advance(now: number): void {
        for (const { location, populations } of this.habitats) {
            if (populations.every((population) => now < population.dueAt)) {
                continue
            }
            const local = this.locals(location.description.id)
            if (
                local.some(
                    (actor) =>
                        actor.controllerKind === 'network_player' &&
                        actor.connected
                )
            ) {
                continue
            }
            const taken = this.occupied(location, local, now)
            for (const population of populations) {
                population.advance(now, (sequence) =>
                    this.spawn(
                        location,
                        population.species,
                        sequence,
                        taken,
                        now
                    )
                )
            }
        }
    }

    private locals(id: string) {
        return [...this.registry.characters.values()].filter(
            (actor) => actor.locationId === id
        )
    }

    private occupied(
        { inventory, navigation }: LocationState,
        local: GameCharacter[],
        now: number
    ): Vector2[] {
        return [
            ...local,
            ...inventory.snapshotChests(now),
            ...(navigation.grid.encounters?.graves ?? []),
        ].map((actor) => actor.position)
    }

    private spawn(
        location: LocationState,
        species: WildSpecies,
        sequence: number,
        taken: Vector2[],
        now: number
    ) {
        const animal = createWildAnimal(
            location.navigation,
            location.description,
            species,
            sequence,
            taken,
            this.seed,
            now
        )
        if (
            animal === undefined ||
            !registerRoomCharacter(animal, this.registry)
        ) {
            return undefined
        }
        taken.push(animal.character.position)
        return animal.character
    }
}
