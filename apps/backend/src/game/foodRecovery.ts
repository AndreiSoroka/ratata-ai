import {
    type GameEventPayload,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { effectiveMaxEnergy, effectiveMaxMana } from './effectiveResources'
import { removeInventoryItem } from './inventory'
import { resetMartyrStreak } from './martyr'
import { consumeResourceRecovery, restoreEnergy } from './resourcePractice'
import { recordVitalityRecovery } from './vitalityPractice'
import { parkCart } from './worldCart'
import { healFood } from './worldInventoryHelpers'

interface FoodRecovery {
    hp: number
    mana: number
    energy: number
}

export function foodRecoveryFor(
    actor: GameCharacter,
    itemId: ItemId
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
    return hp > 0 || mana > 0 || energy > 0 ? { hp, mana, energy } : undefined
}

export function eatInventoryItem(
    actor: GameCharacter,
    itemInstanceId: string,
    now: number
): GameEventPayload[] {
    const item = actor.inventory.find(
        ({ instanceId }) => instanceId === itemInstanceId
    )
    if (item === undefined) {
        return []
    }
    const recovery = foodRecoveryFor(actor, item.itemId)
    if (
        recovery === undefined ||
        removeInventoryItem(actor.inventory, itemInstanceId) === undefined
    ) {
        return []
    }
    parkCart(actor)
    resetMartyrStreak(actor)
    return recoverFromFood(actor, item.itemId, recovery, now)
}

function recoverFromFood(
    actor: GameCharacter,
    itemId: ItemId,
    { hp, mana, energy }: FoodRecovery,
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
