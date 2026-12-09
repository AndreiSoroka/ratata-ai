import type { GameEventPayload } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { applyCharacterDamage } from './characterDamage'
import { clearBakedSatietyForPoison } from './characterHunger'
import { environmentalDeathEvent } from './damageEvents'

export function canSufferPoison(actor: GameCharacter): boolean {
    return (
        actor.alive &&
        actor.trainingTarget === undefined &&
        !actor.tags.has('state.retired')
    )
}

export function applyEnvironmentalPoisonDamage(
    actor: GameCharacter,
    amount: number,
    now: number,
    kind: 'hit' | 'periodic'
): GameEventPayload[] {
    if (amount <= 0 || !canSufferPoison(actor)) {
        return []
    }
    clearBakedSatietyForPoison(actor, now)
    const previousHp = actor.hp
    const existingTaint = Math.min(
        actor.maxHp - previousHp,
        actor.abilities.untrainableHpDamage
    )
    applyCharacterDamage(actor, amount, now, kind)
    actor.abilities.untrainableHpDamage = Math.min(
        actor.maxHp - actor.hp,
        existingTaint + previousHp - actor.hp
    )
    if (actor.alive) {
        return []
    }
    return [environmentalDeathEvent(actor, now)]
}
