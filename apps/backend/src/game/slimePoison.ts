import type { GameEventPayload } from '@my-game-ratata/contracts'

import { resolveCharacterDamage } from './abilityDamage'
import type { GameCharacter } from './character'
import { resolveRespawnDelayMs } from './characterDamage'
import { clearBakedSatietyForPoison } from './characterHunger'
import { advanceHerbPoison, snapshotHerbPoison } from './herbPoison'
import { advancePondPoison, pondPoisonUntil } from './pondPoison'
import { applySlimeStickyHit } from './slimeCombat'
import { slimeBonuses } from './slimeProgression'

const tickMs = 1_000
const tickCount = 3

interface PoisonDose {
    source: GameCharacter
    damage: number
    life: number
    ticksRemaining: number
    nextTickAt: number
}

const doses = new WeakMap<GameCharacter, PoisonDose>()

export function hasActivePoison(actor: GameCharacter, now: number): boolean {
    const venom = doses.get(actor)
    return (
        (venom !== undefined && activeDose(actor, venom)) ||
        snapshotHerbPoison(actor, now)?.expiresAt !== undefined ||
        pondPoisonUntil(actor, now) !== undefined
    )
}

export function advanceCharacterPoison(
    actor: GameCharacter,
    now: number,
    deltaMs: number
): GameEventPayload[] {
    const herb = advanceHerbPoison(actor, now, deltaMs)
    const venom = advanceSlimePoison(actor, now)
    return [...herb, ...venom, ...advancePondPoison(actor, now)]
}

/** Call only when an ordinary melee hit dealt real damage to an opponent. */
export function applySlimeMeleeEffects(
    actor: GameCharacter,
    target: GameCharacter,
    now: number
): void {
    applySlimeStickyHit(actor, target, now)
    const { poisonDamage } = slimeBonuses(actor)
    if (!target.alive || poisonDamage <= 0) {
        return
    }
    const current = doses.get(target)
    if (
        current?.life === target.deathSequence &&
        current.ticksRemaining > 0 &&
        current.damage >= poisonDamage
    ) {
        return
    }
    doses.set(target, {
        source: actor,
        damage: poisonDamage,
        life: target.deathSequence,
        ticksRemaining: tickCount,
        nextTickAt: now + tickMs,
    })
    clearBakedSatietyForPoison(target, now)
}

export function advanceSlimePoison(
    target: GameCharacter,
    now: number
): GameEventPayload[] {
    const dose = doses.get(target)
    if (dose === undefined) {
        return []
    }
    const events: GameEventPayload[] = []
    while (dose.nextTickAt <= now && activeDose(target, dose)) {
        dose.ticksRemaining -= 1
        dose.nextTickAt += tickMs
        const { events: tickEvents, hpDamage } = resolveCharacterDamage({
            actor: dose.source,
            target,
            amount: dose.damage,
            now,
            damageKind: 'poison',
            respawnDelayMs: resolveRespawnDelayMs(target),
        })
        if (hpDamage > 0) {
            clearBakedSatietyForPoison(target, now)
        }
        for (const event of tickEvents) {
            if (event.targetId === target.id) {
                event.locationId = target.locationId
            }
        }
        events.push(...tickEvents)
    }
    if (!activeDose(target, dose)) {
        doses.delete(target)
    }
    return events
}

function activeDose(target: GameCharacter, dose: PoisonDose): boolean {
    return (
        target.alive &&
        dose.life === target.deathSequence &&
        dose.ticksRemaining > 0
    )
}
