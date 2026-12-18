import type { HerbKind, Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { distance } from './math'
import type { AppleMealTarget } from './slimeApples'
export type Food = {
    id: string
    position: Vector2
} & (
    { kind: 'corpse' } | { kind: 'herb'; herbKind: HerbKind } | AppleMealTarget
)

export interface Meal {
    target: Food
    locationId: string
    origin: Vector2
    deathSequence: number
    hpDamageSequence: number
    controlSource: GameCharacter['soul']['controlSource']
    receipt: string
    endsAt: number
}

export const meals = new WeakMap<GameCharacter, Meal>()

export function snapshotSlimeFeeding(actor: GameCharacter, now: number) {
    const meal = meals.get(actor)
    if (meal !== undefined && actor.alive && meal.endsAt > now) {
        return { kind: meal.target.kind, msLeft: meal.endsAt - now }
    }
    return undefined
}

export function canContinue(
    actor: GameCharacter,
    meal: Meal,
    now: number
): boolean {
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
