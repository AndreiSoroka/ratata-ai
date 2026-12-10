import type { StorageKind } from './chests'
import type { ConstellationId } from './development'
import type { FurnaceSnapshot } from './furnace'
import type { Vector2 } from './index'
import type { LocalizedMessage } from './locales'
import type { OvenSnapshot } from './oven'

export * from './environmentGeometry'
export * from './oven'

export type WorldObjectKind =
    | 'sign'
    | StorageKind
    | 'water'
    | 'wall_torch'
    | 'bell'
    | 'quest_board'
    | 'door'
    | 'furnace'
    | 'oven'
    | 'mastery_stone'
export type WaterSource = 'pond' | 'clean' | 'spring'
export type DoorState = 'open' | 'closed' | 'locked'
export const DOOR_ACTIONS = [
    'open',
    'close',
    'knock',
    'lock',
    'unlock',
    'claim_key',
    'copy_key',
    'change_lock',
] as const
export type DoorAction = (typeof DOOR_ACTIONS)[number]

export interface DoorSnapshot {
    state: DoorState
    plot?: true
    lock?: {
        plotId: string
        issued: boolean
        hasKey: boolean
        hasDeed: boolean
        inside: boolean
    }
}

export const DOOR_INTERACTION_RANGE = 48
export const WORLD_OBJECT_INTERACTION_RANGE = 48

export interface WorldObjectBounds {
    x: number
    y: number
    width: number
    height: number
}

export interface WorldObjectSnapshot {
    bell?: { state: import('./cityState').CityBellState; activationId?: string }
    door?: DoorSnapshot
    furnace?: FurnaceSnapshot
    oven?: OvenSnapshot
    masteryStone?: { constellationId: ConstellationId; color: string }
    id: string
    kind: WorldObjectKind
    name?: string
    nameMessage?: LocalizedMessage
    position: Vector2
    bounds: WorldObjectBounds
    /** Exact compound footprint. Bounds alone is only its enclosing rectangle. */
    interactionAreas?: WorldObjectBounds[]
    wallMounted?: true
    depleted: boolean
}

const wallFixtureOffset = 3

export function wallFixtureApproach(bounds: WorldObjectBounds): Vector2 {
    return {
        x: bounds.x + bounds.width / 2,
        y: bounds.y + bounds.height + wallFixtureOffset,
    }
}

export function facesWallFixture(
    approach: Vector2,
    position: Vector2
): boolean {
    return position.y >= approach.y - wallFixtureOffset
}

export interface WorldObjectClientMessage {
    type: 'world_interact'
    objectId: string
    doorAction?: DoorAction
    requestId?: string
}

export function doorActionForState(state: DoorState): DoorAction {
    if (state === 'locked') {
        return 'knock'
    }
    return state === 'open' ? 'close' : 'open'
}

/** Authored entrances face south, with an interior approach for unlocked doors. */
export function doorApproachPoints(
    bounds: WorldObjectBounds,
    state: DoorState,
    plot = false
) {
    const x = bounds.x + bounds.width / 2
    const outside = { x, y: bounds.y + bounds.height + 1 }
    const inside = { x, y: bounds.y - 1 }
    if (!plot) {
        return state === 'locked' ? [outside] : [outside, inside]
    }
    const y = bounds.y + bounds.height / 2
    return state === 'locked'
        ? [outside, inside]
        : [
              outside,
              inside,
              { x: bounds.x - 1, y },
              { x: bounds.x + bounds.width + 1, y },
          ]
}
