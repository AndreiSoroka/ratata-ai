import {
    type AbilityId,
    type CharacterSnapshot,
    isFireSpell,
    type WorldCombatTarget,
} from '@my-game-ratata/contracts'

import { aimedAttackInReach, attackableTarget } from '../../../game/ui/combatTargeting'
import type { HotbarProps } from './hotbarActions'

export type CombatAddress =
    { target: WorldCombatTarget; targetId?: never } | { targetId: string; target?: never }

/** Reach affects approach and hints. An immediate projectile still needs its aim. */
export function focusedTargetBeyondReach(
    props: HotbarProps,
    abilityId: AbilityId,
    address = focusedCombatAddress(props, abilityId)
): boolean {
    if (!address) return false
    const position = address.target ? props.grave?.position : props.target?.position
    return (
        position !== undefined &&
        !aimedAttackInReach(props.player, position, abilityId, props.tileSize, !address.target)
    )
}

/** A visible, compatible focus may still need an approach before the attack can start. */
export function focusedCombatAddress(
    props: HotbarProps,
    abilityId?: AbilityId
): CombatAddress | undefined {
    if (abilityId === 'defensive_stance') return undefined
    return focusedGraveAddress(props, abilityId) ?? focusedCharacterAddress(props, abilityId)
}

function focusedGraveAddress(
    { grave, canReachGrave }: HotbarProps,
    abilityId: AbilityId | undefined
): CombatAddress | undefined {
    if (
        grave?.phase === 'active' &&
        abilityId !== 'sniper_shot' &&
        canReachGrave?.(grave) !== false
    )
        return { target: { kind: 'grave', id: grave.id } }
}

function focusedCharacterAddress(
    { target, canReach, player }: HotbarProps,
    abilityId: AbilityId | undefined
): CombatAddress | undefined {
    if (!target || !isLivingTarget(target) || canReach?.(target) === false) return undefined
    if (!isFireSpell(abilityId ?? '') && !attackableTarget(target, player)) return undefined
    return { targetId: target.id }
}

function isLivingTarget(target: CharacterSnapshot): boolean {
    return target.alive && !target.tags.includes('offline') && !target.life?.retired
}
