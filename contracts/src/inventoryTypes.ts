import type { CartographyItemSummary } from './cartography'
import type { Vector2 } from './index'
import type { EquipmentSlotId, ItemId } from './inventory'
import type { LightSourceKind } from './portableLights'
export interface ItemInstanceSnapshot {
    plotId?: string
    cartography?: CartographyItemSummary
    quantity?: number
    /** Spendable units in the viewer's own bag. Omitted when all units are spendable. */
    spendableQuantity?: number
    durability?: number
    expiresAt?: number
    instanceId: string
    itemId: ItemId
}

export interface WorldItemSnapshot {
    expiresAt?: number
    quantity?: number
    id: string
    itemId: ItemId
    position: Vector2
}

export type EquipmentSnapshot = Partial<
    Record<EquipmentSlotId, ItemInstanceSnapshot>
>

export interface EquipmentChangeSnapshot {
    id: string
    action: 'equip' | 'unequip' | 'swap'
    slot: EquipmentSlotId
    itemId: ItemId
    startedAt: number
    completesAt: number
}

export interface CharacterInventorySnapshot {
    ammunition?: { itemId: import('./armory').ArrowItemId; quantity: number }
    equipment: EquipmentSnapshot
    inventory: ItemInstanceSnapshot[]
    /** Equipped light visibly carried by a living character. */
    lightSource?: LightSourceKind
}

export interface ItemWeaponStats {
    cycleMs?: number
    reachMultiplier?: number
    critBonus?: number
    stunBonus?: number
    maxDamage: number
    minDamage: number
}

export interface ItemStatBonuses {
    armor?: number
    dodgeChance?: number
    footstepRadiusMultiplier?: number
    moveSpeedMultiplier?: number
}

interface GatheringCapability {
    energy: number
    durationMs: number
    wear: number
}

export interface ItemDefinition {
    hands?: 1 | 2
    blade?: boolean
    arrowDamage?: number
    bow?: {
        slingshot?: true
        rangeCells?: number
        damageMultiplier?: number
        cooldownMultiplier?: number
        critBonus?: number
    }
    magic?: { multiplier: number; fireOnly: boolean }
    amulet?: { deityId: import('./progression').DeityId; chanceBonus: number }
    maxStack?: number
    description?: string
    equipmentSlots?: readonly EquipmentSlotId[]
    healHp?: number
    restoreMana?: number
    restoreEnergy?: number
    restoreSatiety?: number
    shelfLifeMs?: number
    id: ItemId
    name: string
    price?: number
    maxDurability?: number
    gathering?: {
        tree?: GatheringCapability & { removalEnergy?: number }
        stone?: GatheringCapability
        bush?: GatheringCapability
    }
    fullRepairPrice?: number
    durabilityWear?: {
        attack?: number
        walkPixels?: number
        hit?: number
    }
    statBonuses?: ItemStatBonuses
    weapon?: ItemWeaponStats
}
