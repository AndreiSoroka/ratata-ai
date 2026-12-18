import {
    type GameEventPayload,
    isBakedItem,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    canRefreshBakedSatiety,
    canRestoreSatiety,
    refreshBakedSatiety,
    restoreSatiety,
    satietyNeedsFood,
    settleSatietyBeforeMeal,
} from './characterHunger'
import { effectiveMaxEnergy, effectiveMaxMana } from './effectiveResources'
import {
    consumeInventoryPortion,
    type InventoryItemInstance,
} from './inventory'
import { itemQuantity } from './inventoryItems'
import { resetMartyrStreak } from './martyr'
import { consumeResourceRecovery, restoreEnergy } from './resourcePractice'
import { reservedInventoryQuantity } from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'
import { hasActivePoison } from './slimePoison'
import { recordVitalityRecovery } from './vitalityPractice'
import { parkCart } from './worldCart'
import { healFood } from './worldInventoryHelpers'

interface FoodRecovery {
    hp: number
    mana: number
    energy: number
    satiety: number
}

export function canGainBakedSatiety(
    actor: GameCharacter,
    now: number
): boolean {
    return canRefreshBakedSatiety(actor, now) && !hasActivePoison(actor, now)
}

export function foodRecoveryFor(
    actor: GameCharacter,
    itemId: ItemId,
    includeSatiety = true
): FoodRecovery | undefined {
    if (actor.creatureType === 'undead' || !isEdibleItem(itemId)) {
        return undefined
    }
    const definition = ITEM_DEFINITIONS[itemId]
    const hp = actor.hp < actor.maxHp ? (definition.healHp ?? 0) : 0
    const mana = Math.min(
        definition.restoreMana ?? 0,
        Math.max(0, effectiveMaxMana(actor) - actor.mana)
    )
    const energy = Math.min(
        definition.restoreEnergy ?? 0,
        Math.max(0, effectiveMaxEnergy(actor) - actor.energy)
    )
    const satiety =
        includeSatiety && canRestoreSatiety(actor)
            ? (definition.restoreSatiety ?? 0)
            : 0
    return hp + mana + energy + satiety > 0
        ? { hp, mana, energy, satiety }
        : undefined
}

export function firstFreshFood(
    inventory: readonly InventoryItemInstance[],
    realNow: number
): InventoryItemInstance | undefined {
    let first: InventoryItemInstance | undefined
    for (const item of inventory) {
        if (
            isFreshFood(item, realNow) &&
            (first === undefined ||
                (item.expiresAt ?? Infinity) < (first.expiresAt ?? Infinity)) &&
            reservedInventoryQuantity(inventory, item.instanceId) <
                itemQuantity(item)
        ) {
            first = item
        }
    }
    return first
}

export function isFreshFood(
    item: InventoryItemInstance,
    realNow: number
): boolean {
    return (
        isEdibleItem(item.itemId) &&
        (item.expiresAt === undefined || item.expiresAt > realNow)
    )
}

export function eatInventoryItem(
    actor: GameCharacter,
    itemInstanceId: string,
    now: number,
    realNow = now
): GameEventPayload[] {
    return eatFoodFromInventory(
        actor,
        actor.inventory,
        itemInstanceId,
        now,
        realNow
    )
}

export function eatFoodFromInventory(
    actor: GameCharacter,
    inventory: InventoryItemInstance[],
    itemInstanceId: string,
    now: number,
    realNow = now
): GameEventPayload[] {
    return canPerformSkillAction(actor, now)
        ? consumeFreshMeal(actor, inventory, itemInstanceId, now, realNow)
        : []
}

/** Resident ration settlement runs at the missed hunger checkpoint, even during work. */
export function eatEmergencyRation(
    actor: GameCharacter,
    inventory: InventoryItemInstance[],
    itemInstanceId: string,
    now: number,
    realNow = now
): GameEventPayload[] {
    return satietyNeedsFood(actor)
        ? consumeFreshMeal(actor, inventory, itemInstanceId, now, realNow)
        : []
}

function consumeFreshMeal(
    actor: GameCharacter,
    inventory: InventoryItemInstance[],
    itemInstanceId: string,
    now: number,
    realNow: number
): GameEventPayload[] {
    const item = inventory.find(
        ({ instanceId }) => instanceId === itemInstanceId
    )
    if (
        item === undefined ||
        !isFreshFood(item, realNow) ||
        !settleSatietyBeforeMeal(actor, now)
    ) {
        return []
    }
    const recovery = foodRecoveryFor(actor, item.itemId)
    const bakedSatiety =
        isBakedItem(item.itemId) && canGainBakedSatiety(actor, now)
    if (
        (recovery === undefined && !bakedSatiety) ||
        !consumeInventoryPortion(inventory, itemInstanceId)
    ) {
        return []
    }
    parkCart(actor)
    resetMartyrStreak(actor)
    if (bakedSatiety) {
        refreshBakedSatiety(actor, now)
    }
    return recoverFromFood(actor, item.itemId, recovery, now)
}

/** The ripe apple remains on its tree until a slime completes the meal. */
export function eatTreeApple(
    actor: GameCharacter,
    now: number,
    take: () => boolean
): GameEventPayload[] {
    if (
        !canPerformSkillAction(actor, now) ||
        !settleSatietyBeforeMeal(actor, now)
    ) {
        return []
    }
    const recovery = foodRecoveryFor(actor, 'food')
    if (recovery === undefined || !take()) {
        return []
    }
    resetMartyrStreak(actor)
    return recoverFromFood(actor, 'food', recovery, now)
}

function recoverFromFood(
    actor: GameCharacter,
    itemId: ItemId,
    { hp, mana, energy, satiety }: FoodRecovery = {
        hp: 0,
        mana: 0,
        energy: 0,
        satiety: 0,
    },
    now: number
): GameEventPayload[] {
    const healing = hp > 0 ? healFood(actor, hp) : { restored: 0, useful: 0 }
    if (mana > 0) {
        consumeResourceRecovery(
            actor,
            'mana',
            mana,
            effectiveMaxMana(actor) - actor.mana
        )
        actor.mana += mana
    }
    restoreSatiety(actor, satiety)
    return [
        {
            actorId: actor.id,
            amount: healing.restored,
            itemId,
            kind: 'item_eat',
        },
        ...recordVitalityRecovery(actor, healing.useful, now),
        ...(energy > 0 ? restoreEnergy(actor, energy, now).events : []),
    ]
}
