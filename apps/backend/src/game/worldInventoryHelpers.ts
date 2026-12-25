import {
    armoryItemIds,
    ARROW_BUNDLE_SIZE,
    clothingItemIds,
    type GameEventPayload,
    getWorldLocationDefinition,
    isArrowItem,
    ITEM_DEFINITIONS,
    type ItemId,
    type Vector2,
} from '@my-game-ratata/contracts'

import { consumeHealingProvenance } from './abilityState'
import type { GameCharacter } from './character'
import { constellationModifiers } from './constellationModifiers'
import {
    createItemInstance,
    type InventoryItemInstance,
    removeInventoryItem,
} from './inventory'
import { resetMartyrStreak } from './martyr'
import { revealOnNoise } from './stealth'
import { parkCart } from './worldCart'
import { withWorldSound } from './worldSound'

const combatLoot = ['simple_sword', ...armoryItemIds] as const
const combatLootChance = 0.9

export function generateChestContents(
    starter = false,
    random: () => number = Math.random,
    dungeon = false,
    realNow = Date.now(),
    locationId?: string
): InventoryItemInstance[] {
    if (starter) {
        return [createItemInstance('food', 1, realNow)]
    }
    const contents: InventoryItemInstance[] = []

    if (
        locationId !== undefined &&
        getWorldLocationDefinition(locationId)?.biome === 'city'
    ) {
        maybeAddChestItem(
            contents,
            'simple_sword',
            combatLootChance,
            random,
            realNow
        )
    } else {
        addCombatLoot(contents, random())
    }
    maybeAddChestItem(contents, 'food', 0.5, random, realNow)
    const clothingChance = 0.3
    const clothingRoll = random()
    if (clothingRoll < clothingChance) {
        const itemId = dungeon
            ? clothingItemIds[
                  Math.floor(
                      (clothingRoll / clothingChance) * clothingItemIds.length
                  )
              ]
            : 'boots'
        if (itemId !== undefined) {
            contents.push(createItemInstance(itemId))
        }
    }

    return contents
}

function addCombatLoot(contents: InventoryItemInstance[], roll: number): void {
    const itemId =
        combatLoot[Math.floor((roll / combatLootChance) * combatLoot.length)]
    if (itemId === undefined) {
        return
    }
    contents.push(
        createItemInstance(itemId, isArrowItem(itemId) ? ARROW_BUNDLE_SIZE : 1)
    )
    const bow = ITEM_DEFINITIONS[itemId].bow
    if (bow !== undefined && bow.slingshot !== true) {
        contents.push(createItemInstance('wooden_arrow', ARROW_BUNDLE_SIZE))
    }
}

export function generateFarmSupplyContents(
    random: () => number = Math.random
): InventoryItemInstance[] {
    return random() < 0.5
        ? [createItemInstance('wheat_seed', 2 + Math.floor(random() * 3))]
        : []
}

export function dropPosition(origin: Vector2, index: number): Vector2 {
    const radius = 18
    const angle = (index % 8) * (Math.PI / 4)

    return {
        x: origin.x + Math.cos(angle) * radius,
        y: origin.y + Math.sin(angle) * radius,
    }
}

export function dropInventoryItem(
    player: GameCharacter,
    itemInstanceId: string,
    locationId: string,
    drop: (item: InventoryItemInstance, origin: Vector2) => Vector2
): GameEventPayload[] {
    const item = removeInventoryItem(player.inventory, itemInstanceId)
    if (item === undefined) {
        return []
    }
    parkCart(player)
    resetMartyrStreak(player)
    revealOnNoise(player)
    const position = drop(item, player.position)
    return [
        withWorldSound(
            { actorId: player.id, itemId: item.itemId, kind: 'item_drop' },
            'drop',
            locationId,
            position
        ),
    ]
}

export function isPointInZones(
    point: Vector2,
    zones: GameCharacter['attackZones']
): boolean {
    return zones.some(
        (zone) =>
            point.x >= zone.minX &&
            point.x <= zone.maxX &&
            point.y >= zone.minY &&
            point.y <= zone.maxY
    )
}

export function discardSpoiledFood(
    player: GameCharacter,
    instanceId: string
): GameEventPayload[] {
    const target = player.inventory.find(
        (item) => item.instanceId === instanceId
    )
    if (
        target?.itemId !== 'spoiled_food' ||
        removeInventoryItem(player.inventory, instanceId) === undefined
    ) {
        return []
    }
    return [
        {
            kind: 'item_discard',
            itemId: target.itemId,
            actorId: player.id,
            audienceIds: [player.id],
        },
    ]
}

export function heal(player: GameCharacter, amount: number): number {
    if (amount <= 0 || !player.alive || player.hp >= player.maxHp) {
        return 0
    }

    const before = player.hp
    player.hp = Math.min(player.maxHp, player.hp + amount)

    return Math.round(player.hp - before)
}

export function healFood(player: GameCharacter, baseHealing: number) {
    const before = player.hp
    const restored = heal(
        player,
        baseHealing + constellationModifiers(player).foodHealingBonus
    )
    return {
        restored,
        useful: consumeHealingProvenance(
            player,
            player.hp - before,
            player.maxHp - before
        ),
    }
}

function maybeAddChestItem(
    contents: InventoryItemInstance[],
    itemId: ItemId,
    chance: number,
    random: () => number,
    realNow: number
): void {
    if (random() < chance) {
        contents.push(createItemInstance(itemId, 1, realNow))
    }
}
