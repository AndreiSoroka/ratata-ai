import {
    ABILITY_DEFINITIONS,
    type ArrowAbilityId,
    ITEM_DEFINITIONS,
    MOVEMENT_RULES,
} from '@my-game-ratata/contracts'

import type { usableBow } from './attackEquipment'
import type { ArrowAttack } from './characterState'
import type { constellationModifiers } from './constellationModifiers'

type ArrowModifiers = Pick<
    ReturnType<typeof constellationModifiers>,
    | 'shotDamageMultiplier'
    | 'shotEnergyDiscount'
    | 'shotRangeCells'
    | 'shotTempoMultiplier'
    | 'shotWhileMoving'
    | 'sniperCooldownReductionMs'
    | 'sniperEnergyDiscount'
    | 'sniperRangeCells'
    | 'sniperWindupReductionMs'
>

export function resolveArrowParameters(
    id: ArrowAbilityId,
    modifiers: ArrowModifiers,
    tileWidth: number = MOVEMENT_RULES.stepDistance,
    walking = true,
    bow?: ReturnType<typeof usableBow>,
    ammunition?: ArrowAttack['ammunition']
) {
    const definition = ABILITY_DEFINITIONS[id]
    const base = arrowDamageRange(id, ammunition)
    const {
        rangeCells: extraCells = 0,
        cooldownMultiplier: tempo = 1,
        damageMultiplier = 1,
    } = bow ?? {}
    const multiplier =
        (id === 'shot' ? modifiers.shotDamageMultiplier : 1) * damageMultiplier
    const damage = base.low * multiplier
    const maxDamage = base.high * multiplier
    if (id === 'sniper_shot') {
        const windupMs = definition.windupMs - modifiers.sniperWindupReductionMs
        const cooldownMs = Math.round(
            (definition.cooldownMs - modifiers.sniperCooldownReductionMs) *
                tempo
        )
        return {
            ...definition,
            damage,
            maxDamage,
            windupMs,
            cooldownMs,
            cycleMs: cooldownMs,
            movementMs: windupMs,
            range: (10 + extraCells + modifiers.sniperRangeCells) * tileWidth,
            energy: definition.energy - modifiers.sniperEnergyDiscount,
        }
    }
    return {
        ...definition,
        cycleMs: 200,
        movementMs:
            modifiers.shotWhileMoving && walking ? 0 : definition.windupMs,
        range: (4 + extraCells + modifiers.shotRangeCells) * tileWidth,
        energy: definition.energy - modifiers.shotEnergyDiscount,
        cooldownMs: Math.round(
            definition.cooldownMs * modifiers.shotTempoMultiplier * tempo
        ),
        damage,
        maxDamage,
    }
}

const pebbleDamage = { low: 2, high: 4 }

/** Roll an integer base first. Apply bow and constellation multipliers before final mitigation. */
export function arrowDamageRange(
    id: ArrowAbilityId,
    ammunition: ArrowAttack['ammunition'] | undefined
) {
    if (ammunition === 'pebble') {
        return pebbleDamage
    }
    const definition = ABILITY_DEFINITIONS[id]
    const bonus =
        ammunition !== undefined
            ? (ITEM_DEFINITIONS[ammunition].arrowDamage ?? 0)
            : 0
    return {
        low: (definition.damage ?? 0) + bonus,
        high: (definition.maxDamage ?? 0) + bonus,
    }
}
