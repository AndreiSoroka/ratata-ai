import {
    type AbilityId,
    isArrowAbility,
    isItemBroken,
    ITEM_DEFINITIONS,
    resolveCombatWeapon,
} from '@my-game-ratata/contracts'

import { tGame } from '@/shared/lib/i18n'

import type { HotbarEmit, HotbarProps } from './hotbarActions'
import type { CombatAddress } from './hotbarCombatTarget'
import type { createGestures } from './hotbarGestures'

export function basicAttackUnavailable(props: HotbarProps, cooldown: number): string | undefined {
    return (
        basicEquipmentReason(props) ??
        (cooldown > 0 ? tGame('game.world.attackOnCooldown') : undefined)
    )
}

export function activateBasicAttack(
    props: HotbarProps,
    emit: HotbarEmit,
    gestures: ReturnType<typeof createGestures>,
    index: number,
    selectedAddress: CombatAddress | undefined
): void {
    if (basicEquipmentReason(props)) return
    const acquired = props.acquireAttackTarget?.()
    const address = resolveAttackAddress(props, acquired, selectedAddress)
    const attack = address ? ({ kind: 'attack', ...address } as const) : null
    const repeating = gestures.repeat(index, { kind: 'attack' }, attack)
    keepAcquiredSelection(acquired, props.target?.id, gestures)
    if (repeating) return
    if (attack && approachesMeleeTarget(props, address)) {
        emit('command', { type: 'auto_action', action: { ...attack, once: true } })
        gestures.markAttackPending(attack)
    } else if (props.player.cooldowns.attackMsLeft <= 0) {
        emit('command', { type: 'attack', ...address })
    }
    if (attack) gestures.remember(index, attack)
}

function keepAcquiredSelection(
    acquiredId: string | undefined,
    previousId: string | undefined,
    gestures: ReturnType<typeof createGestures>
): void {
    if (acquiredId && acquiredId !== previousId)
        gestures.keepAttackSelection(`character:${acquiredId}`)
}

export function basicEquipmentReason({ player }: HotbarProps): string | undefined {
    const weapon = resolveCombatWeapon(player.archetype, player.equipment.weapon)
    if (weapon.broken) return tGame('game.world.weaponBroken')
    if (!weapon.meleeCompatible) return tGame('game.character.meleeOnly')
}

export function projectileEquipmentReason(
    id: AbilityId,
    { player }: HotbarProps
): string | undefined {
    if (!isArrowAbility(id)) return
    const item = player.equipment.weapon
    const bow = item && ITEM_DEFINITIONS[item.itemId].bow
    if (id === 'sniper_shot' && (!bow || bow.slingshot)) return tGame('game.character.requiresBow')
    if (!item || !bow) return tGame('game.character.slingOrBow')
    if (isItemBroken(item)) return tGame('game.world.weaponBroken')
    if (!bow.slingshot && !player.ammunition?.quantity) return tGame('game.character.ammoEmpty')
}

function resolveAttackAddress(
    props: HotbarProps,
    acquired: string | undefined,
    selectedAddress: CombatAddress | undefined
): CombatAddress | undefined {
    if (acquired) return { targetId: acquired }
    return selectedAddress?.target || !props.acquireAttackTarget ? selectedAddress : undefined
}

function approachesMeleeTarget(
    { player, approachGrave }: HotbarProps,
    address: CombatAddress | undefined
): boolean {
    return (
        (player.basicAttackKind ?? 'melee') === 'melee' &&
        (address?.targetId !== undefined || approachGrave === true)
    )
}
