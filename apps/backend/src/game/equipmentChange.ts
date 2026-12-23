import {
    characterEquipmentSlots,
    displacedEquipmentSlots,
    type EquipmentChangeSnapshot,
    type EquipmentSlotId,
    type GameEventPayload,
    type ItemId,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { invalidateWeaponAction } from './combatState'
import {
    canAddInventoryItems,
    canEquipFromBag,
    equipInventoryItem,
    preferredEquipmentSlot,
    unequipItem,
} from './inventory'
import { resetMartyrStreak } from './martyr'
import { prayerAuraEffects } from './prayerAuras'
import { reservedInventoryQuantity } from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'
import { revealOnNoise } from './stealth'
import { parkCart } from './worldCart'
import { equipmentChangeSound } from './worldSound'

interface EquipmentChangeResult {
    accepted: boolean
    error: string | null
    events: GameEventPayload[]
}

interface ChangeWork {
    slot: EquipmentSlotId
    itemId: ItemId
    action: EquipmentChangeSnapshot['action']
    complete: (now: number) => GameEventPayload[] | undefined
}

interface PendingChange {
    view: EquipmentChangeSnapshot
    locationId: string
    lifeStartedAt: number
    x: number
    y: number
    secondSoundAt?: number
    complete: ChangeWork['complete']
}

const pending = new WeakMap<GameCharacter, PendingChange>()
export const slotDuration: Readonly<Record<EquipmentSlotId, number>> = {
    weapon: 1000,
    offhand: 1000,
    boots: 2000,
    light: 1000,
    body: 3000,
}
let nextChangeId = 0

export function equipmentChangeFor(
    actor: GameCharacter
): EquipmentChangeSnapshot | undefined {
    return pending.get(actor)?.view
}

export function canWearEquipmentSlot(
    actor: GameCharacter,
    slot: EquipmentSlotId
): boolean {
    return characterEquipmentSlots[actor.archetype].includes(slot)
}

export function beginInventoryEquip(
    actor: GameCharacter,
    instanceId: string,
    now: number,
    destination?: EquipmentSlotId
): EquipmentChangeResult {
    const item = actor.inventory.find(
        (candidate) => candidate.instanceId === instanceId
    )
    if (item === undefined) {
        return unavailable()
    }
    const slot = destination ?? preferredEquipmentSlot(item)
    if (
        slot === undefined ||
        !canWearEquipmentSlot(actor, slot) ||
        !canEquipFromBag(actor.inventory, actor.equipment, item, slot) ||
        reservedInventoryQuantity(actor.inventory, instanceId) > 0
    ) {
        return unavailable()
    }
    const watched: EquipmentSlotId[] =
        slot === 'weapon' || slot === 'offhand' ? ['weapon', 'offhand'] : [slot]
    const previous = watched.map((key) => actor.equipment[key]?.instanceId)
    const replaces = displacedEquipmentSlots(actor.equipment, item.itemId, slot)
    return beginEquipmentChange(
        actor,
        {
            slot,
            itemId: item.itemId,
            action: replaces.length === 0 ? 'equip' : 'swap',
            complete: () => {
                if (
                    watched.some(
                        (key, index) =>
                            actor.equipment[key]?.instanceId !== previous[index]
                    ) ||
                    !canWearEquipmentSlot(actor, slot)
                ) {
                    return undefined
                }
                const equipped = equipInventoryItem(
                    actor.inventory,
                    actor.equipment,
                    instanceId,
                    slot
                )
                return equipped === undefined ? undefined : []
            },
        },
        now
    )
}

export function beginInventoryUnequip(
    actor: GameCharacter,
    slot: EquipmentSlotId,
    now: number
): EquipmentChangeResult {
    const item = actor.equipment[slot]
    if (item === undefined || !canAddInventoryItems(actor.inventory, [item])) {
        return unavailable()
    }
    return beginEquipmentChange(
        actor,
        {
            slot,
            itemId: item.itemId,
            action: 'unequip',
            complete: () => {
                if (actor.equipment[slot]?.instanceId !== item.instanceId) {
                    return undefined
                }
                return unequipItem(actor.inventory, actor.equipment, slot) ===
                    undefined
                    ? undefined
                    : []
            },
        },
        now
    )
}

export function beginEquipmentChange(
    actor: GameCharacter,
    work: ChangeWork,
    now: number
): EquipmentChangeResult {
    if (
        !canPerformSkillAction(actor, now) ||
        actor.pendingAttack !== undefined ||
        actor.movement.dashUntil > now ||
        prayerAuraEffects(actor, now).feared
    ) {
        return unavailable()
    }
    const { action, slot, itemId } = work
    const phaseDuration = slotDuration[slot]
    const duration = action === 'swap' ? 2 * phaseDuration : phaseDuration
    actor.interruptWork?.()
    cancelCharacterControl(actor)
    actor.clearPath()
    actor.setMoveInput({ x: 0, y: 0 })
    revealOnNoise(actor)
    parkCart(actor)
    actor.lockAction(now, duration)
    const view: EquipmentChangeSnapshot = {
        id: `equipment:${String(++nextChangeId)}`,
        action,
        slot,
        itemId,
        startedAt: now,
        completesAt: now + duration,
    }
    pending.set(actor, {
        view,
        locationId: actor.locationId,
        lifeStartedAt: actor.lifeStartedAt,
        x: actor.position.x,
        y: actor.position.y,
        ...(action === 'swap' ? { secondSoundAt: now + phaseDuration } : {}),
        complete: work.complete,
    })
    return {
        accepted: true,
        error: null,
        events: [equipmentChangeSound(actor, view, phaseDuration)],
    }
}

export function interruptEquipmentChange(
    actor: GameCharacter,
    now: number
): boolean {
    const change = pending.get(actor)
    if (change === undefined) {
        return false
    }
    pending.delete(actor)
    if (actor.actionLockUntil === change.view.completesAt) {
        actor.actionLockUntil = now
    }
    return true
}

export function cancelEquipmentChange(
    actor: GameCharacter,
    now: number
): EquipmentChangeResult {
    const view = equipmentChangeFor(actor)
    if (view === undefined || !interruptEquipmentChange(actor, now)) {
        return unavailable()
    }
    return {
        accepted: true,
        error: null,
        events: [interrupted(actor, view)],
    }
}

export function advanceEquipmentChange(
    actor: GameCharacter,
    now: number
): GameEventPayload[] {
    const change = pending.get(actor)
    if (change === undefined) {
        return []
    }
    const { view } = change
    if (!stillChangingEquipment(actor, change, now)) {
        return cancelEquipmentChange(actor, now).events
    }
    if (now < view.completesAt) {
        if (change.secondSoundAt === undefined || now < change.secondSoundAt) {
            return []
        }
        delete change.secondSoundAt
        return [equipmentChangeSound(actor, view, slotDuration[view.slot])]
    }
    pending.delete(actor)
    if (!canPerformSkillAction(actor, now)) {
        return [interrupted(actor, view)]
    }
    const events = change.complete(now)
    if (events === undefined) {
        return [interrupted(actor, view)]
    }
    if (view.slot === 'weapon' || view.slot === 'offhand') {
        invalidateWeaponAction(actor, now)
    }
    resetMartyrStreak(actor)
    return [
        ...events,
        {
            kind: 'item_equip',
            actorId: actor.id,
            actionId: view.id,
            itemId: view.itemId,
            phase: 'completed',
        },
    ]
}

function stillChangingEquipment(
    actor: GameCharacter,
    change: PendingChange,
    now: number
): boolean {
    return (
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.stunUntil <= now &&
        !prayerAuraEffects(actor, now).feared &&
        actor.locationId === change.locationId &&
        actor.lifeStartedAt === change.lifeStartedAt &&
        actor.position.x === change.x &&
        actor.position.y === change.y
    )
}

function interrupted(
    actor: GameCharacter,
    view: EquipmentChangeSnapshot
): GameEventPayload {
    return {
        kind: 'equipment_change',
        phase: 'interrupted',
        actionId: view.id,
        actorId: actor.id,
        audienceIds: [actor.id],
    }
}

function unavailable(): EquipmentChangeResult {
    return {
        accepted: false,
        error: 'Действие со снаряжением сейчас недоступно.',
        events: [],
    }
}
