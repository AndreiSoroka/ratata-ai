import { WATER_FULLNESS_RULES } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'

interface WaterFullness {
    life: number
    drinks: number[]
    expiresAt: number | undefined
}

const fullness = new WeakMap<GameCharacter, WaterFullness>()

export function recordWaterDrink(actor: GameCharacter, now: number): boolean {
    const { drinkCount, durationMs, windowMs } = WATER_FULLNESS_RULES
    const drinks = (currentFullness(actor)?.drinks ?? []).filter(
        (at) => now - at <= windowMs
    )
    drinks.push(now)
    const overfilled = drinks.length >= drinkCount
    fullness.set(actor, {
        life: actor.deathSequence,
        drinks: overfilled ? [] : drinks,
        expiresAt: overfilled ? now + durationMs : undefined,
    })
    return overfilled
}

export function waterFullnessUntil(
    actor: GameCharacter,
    now: number
): number | undefined {
    const until = currentFullness(actor)?.expiresAt
    return actor.alive && until !== undefined && now < until ? until : undefined
}

function currentFullness(actor: GameCharacter): WaterFullness | undefined {
    const state = fullness.get(actor)
    return state?.life === actor.deathSequence ? state : undefined
}
