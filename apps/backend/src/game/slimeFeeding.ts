import {
    type GameEventPayload,
    type HerbKind,
    SLIME_FEEDING_RANGE,
    type SlimeEatClientMessage,
    type Vector2,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { restoreSatiety } from './characterHunger'
import { distance } from './math'
import type { NavigationService } from './navigation'
import type { RoomLife } from './roomLife'
import { canPerformSkillAction } from './skillProgression'
import type { SlimeHerbs } from './slimeHerbs'
import { creditSlimeHerb, slimeHerbNeeds } from './slimeProgression'

const mealDurationMs = 5_000

type Food = {
    id: string
    position: Vector2
} & ({ kind: 'corpse' } | { kind: 'herb'; herbKind: HerbKind })

interface Meal {
    target: Food
    locationId: string
    origin: Vector2
    deathSequence: number
    hpDamageSequence: number
    controlSource: GameCharacter['soul']['controlSource']
    receipt: string
    endsAt: number
}

const meals = new WeakMap<GameCharacter, Meal>()

export function snapshotSlimeFeeding(actor: GameCharacter, now: number) {
    const meal = meals.get(actor)
    if (meal !== undefined && actor.alive && meal.endsAt > now) {
        return { kind: meal.target.kind, msLeft: meal.endsAt - now }
    }
    return undefined
}

export class SlimeFeeding {
    private sequence = 0
    private readonly search = new WeakMap<
        GameCharacter,
        { until: number; enRoute: boolean; corpsesOnly: boolean }
    >()

    public constructor(
        private readonly herbs: () => SlimeHerbs,
        private readonly life: Pick<
            RoomLife,
            'slimeCorpses' | 'slimeCorpse' | 'eatSlimeCorpse'
        >,
        private readonly navigationFor: (
            actor: GameCharacter
        ) => NavigationService,
        private readonly threatened: (
            actor: GameCharacter,
            now: number
        ) => boolean
    ) {}

    public hold(actor: GameCharacter, now: number): boolean {
        const meal = meals.get(actor)
        if (meal === undefined) {
            return false
        }
        if (!canContinue(actor, meal, now) || this.threatened(actor, now)) {
            this.interrupt(actor)
            return false
        }
        return true
    }

    public interrupt(actor: GameCharacter): void {
        const meal = meals.get(actor)
        if (meal === undefined) {
            return
        }
        meals.delete(actor)
        if (actor.actionLockUntil === meal.endsAt) {
            actor.actionLockUntil = 0
        }
    }

    public choose(
        actor: GameCharacter,
        { targetKind, targetId }: SlimeEatClientMessage,
        now: number
    ): boolean {
        if (
            actor.archetype !== 'slime' ||
            meals.has(actor) ||
            !canPerformSkillAction(actor, now) ||
            this.threatened(actor, now)
        ) {
            return false
        }
        const target = this.target(actor, targetKind, targetId, now)
        if (target === undefined || !this.canReach(actor, target)) {
            return false
        }
        cancelCharacterControl(actor)
        this.begin(actor, target, now)
        return true
    }

    public seek(
        actor: GameCharacter,
        now: number,
        corpsesOnly = false
    ): boolean {
        if (actor.archetype !== 'slime') {
            return false
        }
        if (this.hold(actor, now)) {
            return !corpsesOnly || meals.get(actor)?.target.kind === 'corpse'
        }
        if (!canPerformSkillAction(actor, now)) {
            return false
        }
        const previous = this.search.get(actor)
        if (previous?.corpsesOnly === corpsesOnly && now < previous.until) {
            return previous.enRoute && actor.hasPath()
        }
        if (this.threatened(actor, now)) {
            return false
        }
        return this.seekFood(actor, now, corpsesOnly)
    }

    private seekFood(
        actor: GameCharacter,
        now: number,
        corpsesOnly: boolean
    ): boolean {
        const search = { until: now + 500, enRoute: false, corpsesOnly }
        this.search.set(actor, search)
        const nav = this.navigationFor(actor)
        for (const food of this.candidates(actor, nav, now, corpsesOnly)) {
            if (
                distance(actor.position, food.position) <= SLIME_FEEDING_RANGE
            ) {
                this.begin(actor, food, now)
                return true
            }
            const path = nav.findPathWorld(actor.position, food.position)
            if (path.length > 0) {
                actor.setPath(path)
                search.enRoute = true
                return true
            }
        }
        return false
    }

    public advanceAll(
        actors: Iterable<GameCharacter>,
        now: number,
        publish: (events: GameEventPayload[]) => void
    ): void {
        for (const actor of actors) {
            const events = this.advance(actor, now)
            if (events.length > 0) {
                publish(events)
            }
        }
    }

    public advance(actor: GameCharacter, now: number): GameEventPayload[] {
        if (!this.hold(actor, now)) {
            return []
        }
        const meal = meals.get(actor)
        if (meal === undefined) {
            return []
        }
        const { target } = meal
        const available = this.target(actor, target.kind, target.id, now)
        if (available === undefined || !this.canReach(actor, available)) {
            this.interrupt(actor)
            return []
        }
        if (now < meal.endsAt) {
            return []
        }
        this.interrupt(actor)
        if (target.kind === 'corpse') {
            return this.life.eatSlimeCorpse(actor, target.id, now) ?? []
        }
        const kind = this.herbs().eat(
            actor,
            target.id,
            this.navigationFor(actor),
            now
        )
        if (kind === undefined) {
            return []
        }
        restoreSatiety(actor, 15)
        return creditSlimeHerb(actor, kind, meal.receipt, now)
    }

    private target(
        actor: GameCharacter,
        kind: Food['kind'],
        id: string,
        now: number
    ): Food | undefined {
        if (kind === 'corpse') {
            const corpse = this.life.slimeCorpse(actor, id)
            return corpse === undefined ? undefined : { ...corpse, kind }
        }
        const herb = this.herbs().get(actor.locationId, id, now)
        return herb === undefined ? undefined : { ...herb, kind }
    }

    private canReach(actor: GameCharacter, food: Food): boolean {
        return (
            distance(actor.position, food.position) <= SLIME_FEEDING_RANGE &&
            this.navigationFor(actor).hasLineOfSight(
                actor.position,
                food.position
            )
        )
    }

    private begin(actor: GameCharacter, target: Food, now: number): void {
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        actor.updateFacing({
            x: target.position.x - actor.position.x,
            y: target.position.y - actor.position.y,
        })
        actor.lockAction(now, mealDurationMs)
        meals.set(actor, {
            target,
            locationId: actor.locationId,
            origin: { ...actor.position },
            deathSequence: actor.deathSequence,
            hpDamageSequence: actor.combat.hpDamageSequence,
            controlSource: actor.soul.controlSource,
            receipt: `slime-meal:${String(++this.sequence)}`,
            endsAt: now + mealDurationMs,
        })
    }

    private candidates(
        actor: GameCharacter,
        navigation: NavigationService,
        now: number,
        corpsesOnly: boolean
    ): Food[] {
        const corpses = this.life.slimeCorpses(actor).map((corpse) => ({
            ...corpse,
            kind: 'corpse' as const,
        }))
        const herbs = corpsesOnly
            ? []
            : this.herbs().list(actor.locationId, now)
        const foods = [
            ...corpses,
            ...herbs.map((herb) => ({ ...herb, kind: 'herb' as const })),
        ]
        return foods
            .map((food) => ({
                food,
                distance: distance(actor.position, food.position),
                priority:
                    food.kind === 'corpse'
                        ? 0
                        : slimeHerbNeeds(actor, food.herbKind)
                          ? 1
                          : 2,
            }))
            .filter(
                ({ food, distance }) =>
                    distance <= WILDERNESS_AGGRO_POLICY.sightRadius &&
                    navigation.hasLineOfSight(actor.position, food.position)
            )
            .sort((a, b) =>
                a.priority !== b.priority
                    ? a.priority - b.priority
                    : a.distance !== b.distance
                      ? a.distance - b.distance
                      : a.food.id.localeCompare(b.food.id)
            )
            .map(({ food }) => food)
    }
}

function canContinue(actor: GameCharacter, meal: Meal, now: number): boolean {
    const input = actor.getMoveInput()
    return (
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.locationId === meal.locationId &&
        actor.deathSequence === meal.deathSequence &&
        actor.combat.hpDamageSequence === meal.hpDamageSequence &&
        actor.soul.controlSource === meal.controlSource &&
        actor.stunUntil <= now &&
        distance(actor.position, meal.origin) === 0 &&
        Math.hypot(input.x, input.y) === 0 &&
        !actor.hasPath()
    )
}
