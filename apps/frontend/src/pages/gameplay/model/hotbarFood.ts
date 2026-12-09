import {
    type CharacterSnapshot,
    type EdibleItemId,
    healthNeedsRestoration,
    isBakedItem,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemInstanceSnapshot,
    MAX_SATIETY,
    resourceNeedsRestoration,
} from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { itemIsFresh } from '@/entities/items'
import { tGame } from '@/shared/lib/i18n'

import type { HotbarProps } from './hotbarActions'
import type { HotbarBinding } from './hotbarBindings'

export function useHotbarFood(props: HotbarProps) {
    const inventory = computed(() => {
        const byKind = new Map<EdibleItemId, { count: number; first: ItemInstanceSnapshot }>()
        for (const item of props.player.inventory) {
            if (!isEdibleItem(item.itemId) || !itemIsFresh(item, props.realTime)) continue
            const previous = byKind.get(item.itemId)
            const first =
                previous && (previous.first.expiresAt ?? Infinity) <= (item.expiresAt ?? Infinity)
                    ? previous.first
                    : item
            byKind.set(item.itemId, { first, count: (previous?.count ?? 0) + (item.quantity ?? 1) })
        }
        return byKind
    })
    const types = computed(() => new Set<EdibleItemId>(['food', ...inventory.value.keys()]))
    return {
        types,
        count: (id: EdibleItemId) => inventory.value.get(id)?.count ?? 0,
        first: (id: EdibleItemId) => inventory.value.get(id)?.first,
        unavailable(binding: HotbarBinding | null): string | undefined {
            if (binding?.kind !== 'item' || binding.id === 'sapling') return
            if (props.player.creatureType === 'undead') return tGame('game.world.undeadCannotEat')
            if (!inventory.value.has(binding.id))
                return tGame(
                    binding.id === 'food' ? 'game.world.noApples' : 'game.world.noFreshFood'
                )
            if (!wouldRestoreResource(props.player, binding.id))
                return tGame('game.world.foodNoRecovery')
        },
    }
}

function wouldRestoreResource(player: CharacterSnapshot, id: EdibleItemId): boolean {
    const { healHp = 0, restoreMana = 0, restoreEnergy = 0 } = ITEM_DEFINITIONS[id]
    return (
        (isBakedItem(id) && player.canGainBakedSatiety === true) ||
        wouldRestoreSatiety(player, id) ||
        (healHp > 0 && healthNeedsRestoration(player.health)) ||
        (restoreMana > 0 && resourceNeedsRestoration(player.resources.mana)) ||
        (restoreEnergy > 0 && resourceNeedsRestoration(player.resources.energy))
    )
}

function wouldRestoreSatiety(player: CharacterSnapshot, id: EdibleItemId): boolean {
    return (
        (ITEM_DEFINITIONS[id].restoreSatiety ?? 0) > 0 &&
        (player.resources.satiety ?? MAX_SATIETY) < MAX_SATIETY
    )
}
