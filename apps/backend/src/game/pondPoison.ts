import type { GameEventPayload } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { clearBakedSatietyForPoison } from './characterHunger'
import {
    applyEnvironmentalPoisonDamage,
    canSufferPoison,
} from './environmentalPoisonDamage'

const durationMs = 5 * 60_000
const damageIntervalMs = 15_000

interface PondDose {
    expiresAt: number
    nextDamageAt: number
    deathSequence: number
}

const doses = new WeakMap<GameCharacter, PondDose>()

export function tryPondPoison(
    actor: GameCharacter,
    living: boolean,
    now: number,
    random: () => number
): boolean {
    const chance = living ? 0.95 : 0.1
    if (
        !canSufferPoison(actor) ||
        doseFor(actor) !== undefined ||
        random() >= chance
    ) {
        return false
    }
    doses.set(actor, {
        expiresAt: now + durationMs,
        nextDamageAt: now + damageIntervalMs,
        deathSequence: actor.deathSequence,
    })
    clearBakedSatietyForPoison(actor, now)
    return true
}

export function advancePondPoison(
    actor: GameCharacter,
    now: number
): GameEventPayload[] {
    const dose = doseFor(actor)
    if (dose === undefined) {
        return []
    }
    const through = Math.min(dose.expiresAt, now)
    const events: GameEventPayload[] = []
    while (dose.nextDamageAt <= through) {
        dose.nextDamageAt += damageIntervalMs
        events.push(
            ...applyEnvironmentalPoisonDamage(actor, 1, now, 'periodic')
        )
        if (!actor.alive) {
            break
        }
    }
    if (now >= dose.expiresAt || !canSufferPoison(actor)) {
        doses.delete(actor)
    }
    return events
}

export function pondPoisonUntil(
    actor: GameCharacter,
    now: number
): number | undefined {
    const dose = doseFor(actor)
    return canSufferPoison(actor) && dose !== undefined && dose.expiresAt > now
        ? dose.expiresAt
        : undefined
}

function doseFor(actor: GameCharacter): PondDose | undefined {
    const dose = doses.get(actor)
    return dose?.deathSequence === actor.deathSequence ? dose : undefined
}
