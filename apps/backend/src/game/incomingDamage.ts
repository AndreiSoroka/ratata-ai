import { itemStatBonuses } from '@my-game-ratata/contracts'

import type { CharacterDamageInput } from './abilityDamage'
import { fatZombieBonuses } from './fatZombieModifiers'
import { wearEquippedItem } from './itemDurability'
import type { PrayerAuraEffects } from './prayerAuras'
import * as slimeCombat from './slimeCombat'
import { graveLoanDamageMultiplier } from './undeadSurvivalCombat'
import { undeadDamageMultiplier } from './undeadTactics'

export function scaleIncomingDamage(
    input: CharacterDamageInput,
    hostile: boolean,
    auraEffects: PrayerAuraEffects
): CharacterDamageInput {
    const { actor, target, damageKind, now } = input
    const undeadMultiplier = hostile
        ? undeadDamageMultiplier(actor, target, damageKind, now) *
          graveLoanDamageMultiplier(target, damageKind, now)
        : 1
    const physical = damageKind === 'physical'
    const resistance =
        slimeCombat.slimeResistance(target, damageKind) +
        (physical ? fatZombieBonuses(target).physicalResistance : 0)
    const scaled =
        input.amount *
        auraEffects.damageTakenMultiplier *
        undeadMultiplier *
        (1 - resistance)
    const amount =
        input.roundFinal === true ? Math.max(1, Math.round(scaled)) : scaled
    const armor =
        physical && target.trainingTarget === undefined
            ? (itemStatBonuses(target.equipment.body)?.armor ?? 0) +
              (itemStatBonuses(target.equipment.offhand)?.armor ?? 0)
            : 0
    return {
        ...input,
        amount: armor > 0 && amount > 0 ? Math.max(1, amount - armor) : amount,
    }
}

export function wearShield({ target, damageKind, now }: CharacterDamageInput) {
    return damageKind === 'physical' &&
        itemStatBonuses(target.equipment.offhand)?.armor !== undefined
        ? wearEquippedItem(target, 'offhand', now)
        : []
}
