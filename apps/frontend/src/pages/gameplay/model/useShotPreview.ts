import {
    forwardAbilityAttack,
    forwardShot,
    isArrowAbility,
    type ProjectilePath,
} from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, type Ref, watch } from 'vue'

import { attackAbilityRange } from '../../../game/ui/combatTargeting'
import { projectileEquipmentReason } from './basicHotbar'
import type { HotbarProps } from './hotbarActions'
import type { HotbarBinding } from './hotbarBindings'
import { focusedCombatAddress } from './hotbarCombatTarget'

export function useShotPreview(
    props: HotbarProps,
    bindings: Ref<(HotbarBinding | null)[]>,
    emit: (event: 'shotPreviewChange', path: ProjectilePath | undefined) => void
): void {
    const preview = computed(() => {
        if (props.blocked || !props.player.alive) return undefined
        // The first directional slot owns the single world-space guide.
        const assigned = bindings.value.find(
            (binding) =>
                binding?.kind === 'ability' &&
                (isArrowAbility(binding.id) || binding.id === 'spark') &&
                !projectileEquipmentReason(binding.id, props) &&
                !focusedCombatAddress(props, binding.id)
        )
        if (assigned?.kind !== 'ability') return undefined
        const range = attackAbilityRange(props.player, assigned.id, props.tileSize)
        return assigned.id === 'spark'
            ? forwardAbilityAttack(props.player.position, props.player.facing, 'spark', range)
            : forwardShot(props.player.position, props.player.facing, range)
    })
    watch(preview, (path) => emit('shotPreviewChange', path), { immediate: true })
    onBeforeUnmount(() => emit('shotPreviewChange', undefined))
}
