import {
    type AdventureResourceNode,
    APPLE_HARVEST,
    ARTISAN_LUMBER_RULES,
    ARTISAN_MINING_RULES,
    ARTISAN_MINING_STARS,
    ARTISAN_STARS,
    type GatherOperation,
    ironMineProducts,
    isItemBroken,
    ITEM_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasStar } from './constellations'
import { effectiveWorkEnergy } from './effectiveParameters'
import { standingAppleTree } from './harvestLifecycle'
import {
    addInventoryItems,
    createItemInstance,
    type InventoryItemInstance,
} from './inventory'
import { oreDiscoveryChance } from './oreSight'
import { reservedInventoryQuantity } from './rewardReservations'
export {
    completeGatherOperation,
    growLogMoss,
    recordLogStrike,
    STONE_REGROW_MS,
    stumpBounds,
    TREE_GROW_MS,
} from './harvestLifecycle'
export const MINE_ORE_CHANCE = 0.6
export const MINE_STONE_CHANCE = 0.8
export const STONE_ORE_CHANCE = 0.1
// Twelve divides evenly by every supported strike count in both professions.
const effortPerYield = 12
const fieldEffort = new WeakMap<AdventureResourceNode, number>()
const fieldWorkRules = {
    tree: {
        ...ARTISAN_LUMBER_RULES,
        handStar: ARTISAN_STARS.hand,
        expertStar: ARTISAN_STARS.oneStrike,
        economyStar: ARTISAN_STARS.economy,
    },
    stone: {
        ...ARTISAN_MINING_RULES,
        handStar: ARTISAN_MINING_STARS.hand,
        expertStar: ARTISAN_MINING_STARS.twoStrikes,
        economyStar: ARTISAN_MINING_STARS.economy,
    },
}
interface WorkTool {
    tool?: InventoryItemInstance | undefined
    energy: number
    duration: number
    wear: number
}
export function operationMatches(
    node: AdventureResourceNode,
    operation: GatherOperation
): boolean {
    if (operation === 'pick_apples' || operation === 'shake_apple_tree') {
        return standingAppleTree(node) && (node.appleHarvest?.quantity ?? 0) > 0
    }
    return operation === 'harvest'
        ? node.phase === 'ready' && node.remaining > 0
        : node.source === 'tree' &&
              (operation === 'clear_stump'
                  ? node.phase === 'stump'
                  : node.phase === 'growing')
}
export function harvestOutputs(
    node: AdventureResourceNode,
    operation: GatherOperation,
    realNow = Date.now
): InventoryItemInstance[] {
    if (operation === 'pick_apples') {
        const quantity = node.appleHarvest?.quantity ?? 0
        return quantity > 0
            ? [createItemInstance('food', quantity, realNow())]
            : []
    }
    if (['cut_sapling', 'shake_apple_tree'].includes(operation)) {
        return []
    }
    if (isIronMine(node)) {
        return ironMineProducts.map((itemId) => createItemInstance(itemId))
    }
    const outputs = [
        createItemInstance(operation === 'clear_stump' ? 'wood' : node.kind),
    ]
    if (isStandingTreeHarvest(node, operation) && node.remaining === 1) {
        if (node.treeSize !== 'small') {
            outputs.push(createItemInstance('sapling', 2))
        }
        outputs.push(createItemInstance('brushwood'))
    }
    return outputs
}

function isIronMine(node: AdventureResourceNode): boolean {
    return node.source === 'stone' && node.kind === 'iron_ore'
}

function isStandingTreeHarvest(
    node: AdventureResourceNode,
    operation: GatherOperation
): boolean {
    return node.source === 'tree' && operation === 'harvest'
}

export function isFieldStrikeHarvest(
    node: AdventureResourceNode,
    operation: GatherOperation
): node is AdventureResourceNode & { source: keyof typeof fieldWorkRules } {
    return (
        operation === 'harvest' &&
        (node.source === 'tree' || node.source === 'stone')
    )
}

export function commitGatherYield(
    actor: GameCharacter,
    node: AdventureResourceNode,
    operation: GatherOperation,
    random: () => number = Math.random,
    realNow = Date.now
): { complete: boolean; outputs: InventoryItemInstance[] } | undefined {
    if (
        isFieldStrikeHarvest(node, operation) &&
        !advanceFieldEffort(actor, node)
    ) {
        return { complete: false, outputs: [] }
    }
    const possible = harvestOutputs(node, operation, realNow)
    const outputs = isIronMine(node)
        ? possible.filter(
              (item) =>
                  random() <
                  (item.itemId === 'iron_ore'
                      ? oreDiscoveryChance(actor, MINE_ORE_CHANCE)
                      : MINE_STONE_CHANCE)
          )
        : possible
    if (!addInventoryItems(actor.inventory, outputs)) {
        return undefined
    }
    if (operation !== 'pick_apples') {
        fieldEffort.delete(node)
    }
    return { complete: true, outputs }
}

function advanceFieldEffort(
    actor: GameCharacter,
    node: AdventureResourceNode & { source: keyof typeof fieldWorkRules }
): boolean {
    const rules = fieldWorkRules[node.source]
    const strikes = hasStar(actor, rules.expertStar)
        ? rules.masterStrikes
        : hasStar(actor, rules.handStar)
          ? rules.handStrikes
          : rules.baseStrikes
    const next = (fieldEffort.get(node) ?? 0) + effortPerYield / strikes
    if (next >= effortPerYield) {
        return true
    }
    fieldEffort.set(node, next)
    return false
}

export function gatheringTool(
    actor: GameCharacter,
    node: AdventureResourceNode,
    operation: GatherOperation
): WorkTool | undefined {
    if (operation === 'pick_apples' || operation === 'shake_apple_tree') {
        return {
            energy: operation === 'pick_apples' ? APPLE_HARVEST.energy : 0,
            duration: APPLE_HARVEST.durationMs,
            wear: 0,
        }
    }
    if (node.source === 'branches') {
        return { energy: 0, duration: 800, wear: 0 }
    }
    const source = node.source ?? 'stone'
    const tool = selectGatheringTool(actor, source, operation)
    const gathering =
        tool === undefined ? undefined : ITEM_DEFINITIONS[tool.itemId].gathering
    const capability = gathering?.[source]
    if (capability === undefined) {
        return source === 'bush'
            ? { energy: effectiveWorkEnergy(actor, 1), duration: 800, wear: 0 }
            : undefined
    }
    const base = gatherEnergy(
        actor,
        node,
        operation,
        capability.energy,
        gathering?.tree?.removalEnergy
    )
    return {
        tool,
        energy: effectiveWorkEnergy(actor, base),
        duration: capability.durationMs,
        wear: capability.wear,
    }
}

function gatherEnergy(
    actor: GameCharacter,
    node: AdventureResourceNode,
    operation: GatherOperation,
    energy: number,
    removalEnergy = energy
): number {
    if (operation !== 'harvest') {
        return removalEnergy
    }
    if (isFieldStrikeHarvest(node, operation)) {
        const rules = fieldWorkRules[node.source]
        if (hasStar(actor, rules.economyStar)) {
            return energy * rules.energyMultiplier
        }
    }
    return energy
}

function selectGatheringTool(
    actor: GameCharacter,
    source: 'tree' | 'stone' | 'bush',
    operation: GatherOperation
): InventoryItemInstance | undefined {
    const weapon = actor.equipment.weapon
    const held =
        weapon !== undefined && canUseTool(weapon, source, operation)
            ? weapon
            : undefined
    if (
        !hasStar(actor, ARTISAN_STARS.root) ||
        (held !== undefined && (source !== 'tree' || isAxe(held)))
    ) {
        return held
    }
    const bag = actor.inventory.filter(
        (item) =>
            canUseTool(item, source, operation) &&
            reservedInventoryQuantity(actor.inventory, item.instanceId) === 0
    )
    return (source === 'tree' ? bag.find(isAxe) : undefined) ?? held ?? bag[0]
}

function canUseTool(
    item: InventoryItemInstance,
    source: 'tree' | 'stone' | 'bush',
    operation: GatherOperation
): boolean {
    return (
        !isItemBroken(item) &&
        (operation !== 'clear_stump' || isAxe(item)) &&
        ITEM_DEFINITIONS[item.itemId].gathering?.[source] !== undefined
    )
}

function isAxe(item: InventoryItemInstance): boolean {
    return item.itemId === 'axe' || item.itemId === 'stone_axe'
}
