import {
    type AdventureResourceNode,
    type GameEventPayload,
    TREE_PROFILES,
} from '@my-game-ratata/contracts'

import {
    recordMineHarvest,
    recordStoneHarvest,
    recordWoodHarvest,
} from './artisanProgression'
import type { GameCharacter } from './character'
import { STONE_ORE_CHANCE } from './harvestRules'
import { createItemInstance, type InventoryItemInstance } from './inventory'
import { oreDiscoveryChance } from './oreSight'

export interface HarvestDrops {
    random: () => number
    realNow?: () => number
    drop: (
        actor: GameCharacter,
        item: InventoryItemInstance,
        node: AdventureResourceNode
    ) => void
}

export function recordFieldYield(
    actor: GameCharacter,
    node: AdventureResourceNode,
    now: number,
    drops?: HarvestDrops
): GameEventPayload[] {
    const depleted = node.remaining === 0
    if (node.source === 'stone') {
        if (node.kind === 'iron_ore') {
            return recordMineHarvest(actor, depleted, now)
        }
        if (
            node.kind === 'stone' &&
            drops !== undefined &&
            drops.random() < oreDiscoveryChance(actor, STONE_ORE_CHANCE)
        ) {
            drops.drop(actor, createItemInstance('iron_ore'), node)
        }
        return recordStoneHarvest(actor, depleted, now)
    }
    dropTreeLoot(actor, node, drops)
    return recordWoodHarvest(actor, depleted, now)
}

function dropTreeLoot(
    actor: GameCharacter,
    node: AdventureResourceNode,
    drops?: HarvestDrops
): void {
    if (node.treeProfile === undefined || drops === undefined) {
        return
    }
    for (const loot of TREE_PROFILES[node.treeProfile].sideDrops) {
        if (drops.random() < loot.chance) {
            drops.drop(
                actor,
                createItemInstance(
                    loot.itemId,
                    loot.quantity,
                    drops.realNow?.()
                ),
                node
            )
        }
    }
}
