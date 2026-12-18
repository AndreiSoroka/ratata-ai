import type { ItemId } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cityResidents } from './cityResidents'
import { gateGuardIds } from './gateGuards'
import {
    addInventoryItem,
    createItemInstance,
    preferredEquipmentSlot,
} from './inventory'

const contents: Record<string, readonly ItemId[]> = {
    ...Object.fromEntries(
        cityResidents.map((resident) => [resident.id, ['food'] as const])
    ),
    npc_friendly_girl_1: ['food'],
    npc_merchant_1: ['food', 'simple_sword'],
    npc_cleric_1: ['food'],
    npc_scholar_1: ['food'],
    npc_princess_1: ['food', 'boots'],
    npc_veteran_1: ['food', 'old_sword'],
    ...Object.fromEntries(
        [...gateGuardIds].map((id) => [id, ['food'] as const])
    ),
    npc_magic_slime_1: ['food'],
}
const pocketGear = new WeakMap<GameCharacter, ReadonlySet<string>>()

export function isAuthoredPocketGear(
    actor: GameCharacter,
    instanceId: string
): boolean {
    return pocketGear.get(actor)?.has(instanceId) === true
}

/** Initial world content, never replenished by snapshots, respawning or another steal request. */
export function seedNpcPockets(
    characters: Iterable<GameCharacter>,
    realNow = Date.now()
): void {
    for (const character of characters) {
        if (
            character.controllerKind === 'network_player' ||
            pocketGear.has(character)
        ) {
            continue
        }
        const gear = new Set<string>()
        pocketGear.set(character, gear)
        for (const itemId of contents[character.id] ?? []) {
            const item = createItemInstance(itemId, 1, realNow)
            if (
                addInventoryItem(character.inventory, item) &&
                preferredEquipmentSlot(item) !== undefined
            ) {
                gear.add(item.instanceId)
            }
        }
    }
}
