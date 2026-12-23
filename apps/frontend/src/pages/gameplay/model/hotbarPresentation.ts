import {
    type AbilityId,
    isArrowAbility,
    isAttackAbility,
    ITEM_DEFINITIONS,
} from '@my-game-ratata/contracts'

import { itemSatietyLabel } from '@/entities/items'
import { abilityUsage } from '@/entities/progression'
import { abilityName, itemName, tGame } from '@/shared/lib/i18n'

import { basicAttackLabel, bladeActionTooltip } from './bladeHotbar'
import type { HotbarProps } from './hotbarActions'
import type { HotbarBinding } from './hotbarBindings'
import { focusedCombatAddress, focusedTargetBeyondReach } from './hotbarCombatTarget'
import { magicActionTooltip } from './magicHotbar'

export function arrowCount(binding: HotbarBinding, player: HotbarProps['player']) {
    if (binding.kind !== 'ability' || !isArrowAbility(binding.id)) return
    const weapon = player.equipment.weapon
    const bow = weapon && ITEM_DEFINITIONS[weapon.itemId].bow
    if (bow && !bow.slingshot) return player.ammunition?.quantity ?? 0
}

export function abilityCostLabel(player: HotbarProps['player'], id: AbilityId): string {
    const { mana, energy } = abilityUsage(player, id)
    return tGame('game.character.abilityCost', { mana, energy })
}

export function bindingLabel(
    binding: HotbarBinding | null,
    player?: HotbarProps['player']
): string {
    if (!binding) return tGame('game.world.emptyQuickSlot')
    if (binding.kind === 'attack')
        return player ? basicAttackLabel(player) : tGame('game.world.basicAttack')
    return binding.kind === 'item'
        ? binding.id === 'sapling'
            ? tGame('game.world.plantTree')
            : itemName(binding.id)
        : abilityName(binding.id)
}
export function actionTooltip(binding: HotbarBinding | null, props: HotbarProps): string {
    if (binding?.kind === 'item' && binding.id !== 'sapling') {
        return [itemName(binding.id), itemSatietyLabel(binding.id)].filter(Boolean).join(' · ')
    }
    if (
        binding?.kind === 'ability' &&
        isAttackAbility(binding.id) &&
        focusedTargetBeyondReach(props, binding.id)
    )
        return tGame('game.world.attackApproachesTarget')
    return (
        bladeActionTooltip(binding, props) ??
        rangedActionTooltip(binding, props) ??
        magicActionTooltip(binding, props) ??
        bindingLabel(binding)
    )
}

function rangedActionTooltip(
    binding: HotbarBinding | null,
    props: HotbarProps
): string | undefined {
    if (binding?.kind !== 'ability') return undefined
    if (isArrowAbility(binding.id)) {
        const shot = abilityUsage(props.player, binding.id)
        const parameters = {
            ability: abilityName(binding.id),
            energy: shot.energy,
            seconds: shot.windupMs / 1000,
        }
        return !focusedCombatAddress(props, binding.id)
            ? tGame('game.world.forwardShot', {
                  ...parameters,
                  direction: { up: '↑', down: '↓', left: '←', right: '→' }[props.player.facing],
              })
            : tGame('game.world.aimingShot', parameters)
    }
    if (binding.id === 'spark' && !focusedCombatAddress(props, binding.id))
        return tGame('game.world.forwardSpark', {
            direction: { up: '↑', down: '↓', left: '←', right: '→' }[props.player.facing],
            mana: abilityUsage(props.player, 'spark').mana,
            energy: abilityUsage(props.player, 'spark').energy,
        })
    return undefined
}
