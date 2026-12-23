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
    equipment: EquipmentSnapshot
    inventory: ItemInstanceSnapshot[]
    /** Equipped light visibly carried by a living character. */
    lightSource?: LightSourceKind
}
