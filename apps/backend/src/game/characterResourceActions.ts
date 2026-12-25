import type { GameCharacter } from './character'
import { RESOURCE_RECOVERY_DELAY_MS } from './characterConfig'
import { type AttackResourceSpend, spendResource } from './characterState'
import { effectiveAttackEnergyCost } from './effectiveParameters'

export function canSpendAttackResources(actor: GameCharacter): boolean {
    return (
        actor.energy >= effectiveAttackEnergyCost(actor) &&
        actor.mana >= actor.config.resources.attackManaCost
    )
}

export function spendAttackResources(
    actor: GameCharacter,
    now: number
): AttackResourceSpend {
    const resources = actor.config.resources
    const fullyPowered = canSpendAttackResources(actor)
    const canStun = fullyPowered
    actor.spendEnergy(effectiveAttackEnergyCost(actor), now)
    actor.spendMana(resources.attackManaCost, now)
    return { canStun, fullyPowered }
}

type Resource = keyof GameCharacter['recoveryBlockedUntil']

export function delayRecovery(
    actor: GameCharacter,
    resource: Resource,
    at: number
): void {
    actor.recoveryBlockedUntil[resource] = Math.max(
        actor.recoveryBlockedUntil[resource],
        at + RESOURCE_RECOVERY_DELAY_MS
    )
}

/** Payment starts the pause even if the action misses or earns no practice. */
export function payResource(
    actor: GameCharacter,
    resource: Resource,
    amount: number,
    now: number
): number {
    const before = actor[resource]
    actor[resource] = spendResource(before, amount)
    const paid = before - actor[resource]
    if (paid > 0) {
        delayRecovery(actor, resource, now)
    }
    return paid
}

/** Imposed losses, such as a blow from an opponent, cost no recovery time. */
export function drainCharacterEnergy(
    actor: GameCharacter,
    amount: number
): number {
    const before = actor.energy
    actor.energy = spendResource(before, amount)
    return before - actor.energy
}
