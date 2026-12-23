import {
    type ArrowAbilityId,
    type AttackAbilityId,
    isArrowAbility,
    isItemBroken,
    ITEM_DEFINITIONS,
    resolveCombatWeapon,
} from '@my-game-ratata/contracts'

import { availableAmmunition } from './ammunition'
import type { GameCharacter } from './character'
import type { ArrowAttack } from './characterState'

export function usableBow(actor: GameCharacter) {
    const weapon = actor.equipment.weapon
    return weapon === undefined || isItemBroken(weapon)
        ? undefined
        : ITEM_DEFINITIONS[weapon.itemId].bow
}

export function projectileFor(
    actor: GameCharacter,
    id: ArrowAbilityId
): ArrowAttack['ammunition'] | undefined {
    const bow = usableBow(actor)
    if (bow === undefined) {
        return undefined
    }
    if (bow.slingshot) {
        return id === 'shot' ? 'pebble' : undefined
    }
    const supply = availableAmmunition(actor)
    return supply !== undefined && supply.quantity > 0
        ? supply.itemId
        : undefined
}

/** Every approach and action rechecks the same equipment as a direct attack. */
export function attackEquipmentReady(
    actor: GameCharacter,
    id?: AttackAbilityId
): boolean {
    if (isArrowAbility(id)) {
        return projectileFor(actor, id) !== undefined
    }
    if (id !== undefined && id !== 'skeleton_strike') {
        return true
    }
    const weapon = resolveCombatWeapon(actor.archetype, actor.equipment.weapon)
    return weapon.meleeCompatible && !weapon.broken
}

export function basicEquipmentReady(actor: GameCharacter): boolean {
    const kind = actor.config.basicAttackKind
    return (
        kind === 'spark' ||
        attackEquipmentReady(actor, kind === 'arrow' ? 'shot' : undefined)
    )
}
