import type { AdventureActionResult } from './adventureTrading'
import type { FurnaceAttendance } from './furnaceActivity'
import type { InventoryItemInstance } from './inventory'
import type { WorldObjectDefinition } from './worldObjectData'

export interface Batch {
    kind: 'batch'
    site: WorldObjectDefinition
    readyAt: number
    attendance?: FurnaceAttendance
    warehouse: boolean
}

export interface PublicIron {
    kind: 'public_iron'
    site: WorldObjectDefinition
    iron: InventoryItemInstance
}

export interface Receipt {
    signature: string
    result: AdventureActionResult
}
