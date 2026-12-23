import type { Vector2 } from './index'
import type { MarkerDefinition } from './scenarios'

export const CARTOGRAPHER_ID = 'npc_cartographer_1'
export const CARTOGRAPHY_SUPPLY_IDS = ['map_paper', 'quill', 'map_ink'] as const
export type CartographySupplyId = (typeof CARTOGRAPHY_SUPPLY_IDS)[number]
export const CARTOGRAPHY_STARS = {
    root: 'cartography.root',
    fast: 'cartography.fast',
    eye: 'cartography.eye',
    master: 'cartography.master',
    copy: 'cartography.copy',
    merge: 'cartography.merge',
    dungeon: 'cartography.dungeon',
    sketch: 'cartography.sketch',
    ink: 'cartography.ink',
} as const

export interface CartographySurfaceDrawing {
    width: number
    height: number
    road: number[]
    water: number[]
    trees: number[]
    symbols: Array<{
        kind: 'town' | 'ruins' | 'mine' | 'dungeon' | 'building'
        x: number
        y: number
    }>
}

export interface CartographyArea {
    id: string
    name: string
    column: number
    row: number
    drawing: CartographySurfaceDrawing
}

export interface CartographyRoom {
    id: string
    bounds: { x: number; y: number; width: number; height: number }
    secret?: true
}

export interface CartographyPath {
    from: string
    to: string
    cells: number[]
}

export interface CartographyFloor {
    id: string
    floor: number
    width: number
    height: number
    roomCount: number
    rooms: CartographyRoom[]
    corridors: number[]
}

export interface CartographyStair {
    id: string
    from: { locationId: string; roomId: string; position: Vector2 }
    to: { locationId: string; roomId: string; position: Vector2 }
}

export interface CartographyItemSummary {
    key?: string
    areaIds?: string[]
    name: string
    author: string
    coverage: number
    entries: string[]
}

export interface CartographyMapSnapshot {
    instanceId: string
    key: string
    kind: 'surface' | 'dungeon'
    name: string
    author: string
    coverage: number
    revision: number
    areas: CartographyArea[]
    floors: CartographyFloor[]
    stairs: CartographyStair[]
    observations: Record<string, number>
}

export type CartographyOrderWait =
    | { reason: 'queued' | 'artisan_unavailable' | 'warehouse_unavailable' }
    | {
          reason: 'missing_supplies'
          missing: Array<{ itemId: CartographySupplyId; quantity: number }>
      }

export interface CartographyNestorSnapshot {
    supplies: Array<{
        itemId: CartographySupplyId
        stock: number
        price: number
    }>
    offerMaps: Array<{
        key: string
        name: string
        coverage: number
        price: number
    }>
    orders: Array<{
        id: string
        name: string
        coverage: number
        remaining: number
        readyAt?: number
        waiting?: CartographyOrderWait
    }>
    quote?: {
        mapId: string
        revision: string
        newCount: number
        total: number
        coverage: number
    }
}

export interface CartographySnapshot {
    learned: boolean
    canCopy: boolean
    canMerge: boolean
    columns: number
    rows: number
    maps: CartographyMapSnapshot[]
    surveys: Array<{ id: string; position: Vector2; recordedOn?: string[] }>
    surveyRequired?: number
    /** Owner-only scenario markers, converted to tile coordinates for atlas drawings. */
    personalMarkers?: MarkerDefinition[]
    pose?: { locationId: string; position: Vector2 }
    nestor?: CartographyNestorSnapshot
    notice?: { id: number; text: { ru: string; en: string } }
}

export type CartographyCommand = { type: 'cartography' } & (
    | { action: 'open' | 'close' | 'learn' }
    | { action: 'survey' | 'sketch'; pointId: string; mapId?: string }
    | { action: 'copy' | 'quote'; mapId: string }
    | { action: 'merge'; mapIds: string[] }
    | ({ requestId: string } & (
          | {
                action: 'sell'
                mapId: string
                revision: string
                expectedTotal: number
            }
          | { action: 'order'; key: string; expectedTotal: number }
          | { action: 'claim'; orderId: string; expectedTotal: number }
          | {
                action: 'buy_supply'
                itemId: CartographySupplyId
                quantity: number
                expectedTotal: number
            }
      ))
)
