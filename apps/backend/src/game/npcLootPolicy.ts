import {
    displacedEquipmentSlots,
    type EquipmentActionClientMessage,
    type EquipmentSlotId,
    type GameEventPayload,
    type InventoryActionClientMessage,
    isItemBroken,
    ITEM_DEFINITIONS,
    PORTABLE_LIGHT_RADIUS,
    resolveCombatWeapon,
} from '@my-game-ratata/contracts'

import type { CompanionWorld } from './agentDecisions'
import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { canWearEquipmentSlot, equipmentChangeFor } from './equipmentChange'
import { foodRecoveryFor } from './foodRecovery'
import {
    type InventoryItemInstance,
    itemFitsSlot,
    preferredEquipmentSlot,
} from './inventory'
import { isAuthoredPocketGear } from './npcPockets'
import { NPC_OBSERVATION_RADIUS } from './queries'
import { reservedInventoryQuantity } from './rewardReservations'
import type { GameRoom } from './room'
import { slimeFeedingFor } from './roomSlimeFeeding'
import { SAVVA_ID } from './savvaTerritory'
import { canPerformSkillAction } from './skillProgression'
import { isIssuedFieldWorkerEquipment } from './workerEquipment'

export function tryUseMobLoot(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    return (
        slimeFeedingFor(room)?.seek(actor, now) === true ||
        tryUseNpcLoot(actor, room, now) ||
        room.requestScavenge(actor, now)
    )
}

export function tryUseNpcLoot(
    actor: GameCharacter,
    world: Pick<
        CompanionWorld,
        'requestInventoryAction' | 'findVisibleTarget'
    > & {
        publishEvents(events: GameEventPayload[]): void
    },
    now: number
): boolean {
    if (equipmentChangeFor(actor) !== undefined) {
        return true
    }
    if (
        actor.soul.controlSource !== 'script' ||
        !canPerformSkillAction(actor, now)
    ) {
        return false
    }
    const intention = npcLootIntention(actor)
    if (
        intention === undefined ||
        world.findVisibleTarget(actor, NPC_OBSERVATION_RADIUS, now) !==
            undefined
    ) {
        return false
    }
    const result = world.requestInventoryAction?.(actor, intention, now)
    if (result?.accepted !== true) {
        return false
    }
    world.publishEvents(result.events)
    return true
}

// Ranged companions choose a bow explicitly when they have a target.
function keepsBasicAttack(
    actor: GameCharacter,
    item: InventoryItemInstance,
    slot: EquipmentSlotId
) {
    return (
        slot !== 'weapon' ||
        actor.config.basicAttackKind !== 'melee' ||
        resolveCombatWeapon(actor.archetype, item).meleeCompatible
    )
}

export function npcLootIntention(
    actor: GameCharacter
): InventoryActionClientMessage | undefined {
    const hungry = satietyNeedsFood(actor)
    // Savva's own controller chooses the earliest expiring ration when hungry.
    const food =
        actor.id === SAVVA_ID
            ? undefined
            : actor.inventory.find(
                  (item) =>
                      foodRecoveryFor(actor, item.itemId, hungry) !==
                          undefined && !isReserved(actor, item)
              )
    if (food !== undefined) {
        return {
            type: 'inventory_action',
            action: 'eat',
            itemInstanceId: food.instanceId,
        }
    }

    let best: { item: InventoryItemInstance; slot: EquipmentSlotId } | undefined
    for (const item of actor.inventory) {
        const slot = preferredEquipmentSlot(item)
        if (
            slot === undefined ||
            !canNpcEquip(actor, item, slot) ||
            !keepsBasicAttack(actor, item, slot)
        ) {
            continue
        }
        if (
            best === undefined ||
            (best.slot === slot && isStrictUpgrade(item, best.item))
        ) {
            best = { item, slot }
        }
        if (actor.archetype !== 'human') {
            break
        }
    }
    return best === undefined
        ? undefined
        : {
              type: 'inventory_action',
              action: 'equip',
              itemInstanceId: best.item.instanceId,
          }
}

export function allowsNpcEquipmentDecision(
    actor: GameCharacter,
    decision: InventoryActionClientMessage | EquipmentActionClientMessage
): boolean {
    if (decision.type === 'equipment_action') {
        const equipped = actor.equipment[decision.slot]
        return (
            equipped !== undefined &&
            !isIssuedFieldWorkerEquipment(actor, equipped) &&
            (actor.archetype === 'human' || isItemBroken(equipped))
        )
    }
    if (decision.action !== 'equip') {
        return true
    }
    const item = actor.inventory.find(
        ({ instanceId }) => instanceId === decision.itemInstanceId
    )
    const slot =
        item === undefined
            ? undefined
            : (decision.slot ?? preferredEquipmentSlot(item))
    return (
        item !== undefined &&
        slot !== undefined &&
        canNpcEquip(actor, item, slot)
    )
}

function canNpcEquip(
    actor: GameCharacter,
    item: InventoryItemInstance,
    slot: EquipmentSlotId
): boolean {
    if (
        !canWearEquipmentSlot(actor, slot) ||
        displacedEquipmentSlots(actor.equipment, item.itemId, slot).some(
            (key) => key !== slot
        ) ||
        !itemFitsSlot(item, slot) ||
        isItemBroken(item) ||
        isAuthoredPocketGear(actor, item.instanceId) ||
        isReserved(actor, item)
    ) {
        return false
    }
    const equipped = actor.equipment[slot]
    return (
        equipped === undefined ||
        (!isIssuedFieldWorkerEquipment(actor, equipped) &&
            (isItemBroken(equipped) ||
                (actor.archetype === 'human' &&
                    isStrictUpgrade(item, equipped))))
    )
}

function isReserved(
    actor: GameCharacter,
    item: InventoryItemInstance
): boolean {
    return reservedInventoryQuantity(actor.inventory, item.instanceId) > 0
}

/** More of each benefit (including quieter steps), with no weaker benefit. */
function isStrictUpgrade(
    candidate: InventoryItemInstance,
    current: InventoryItemInstance
): boolean {
    const after = benefits(candidate)
    const before = benefits(current)
    const change = after.map((value, index) => value - (before[index] ?? value))
    return (
        change.every((value) => value >= 0) && change.some((value) => value > 0)
    )
}

function benefits({ itemId }: InventoryItemInstance): number[] {
    const { statBonuses = {}, weapon = { minDamage: 0, maxDamage: 0 } } =
        ITEM_DEFINITIONS[itemId]
    const {
        armor = 0,
        dodgeChance = 0,
        moveSpeedMultiplier = 1,
        footstepRadiusMultiplier = 1,
    } = statBonuses
    return [
        weapon.minDamage,
        weapon.maxDamage,
        armor,
        dodgeChance,
        moveSpeedMultiplier,
        -footstepRadiusMultiplier,
        itemId === 'torch' || itemId === 'lantern'
            ? PORTABLE_LIGHT_RADIUS[itemId]
            : 0,
    ]
}
