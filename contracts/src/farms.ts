import type { Vector2 } from './index'
import { getWorldLocationDefinition } from './world.ts'

export interface FarmPlotDefinition {
    id: string
    locationId: string
    position: Vector2
    crop: 'wheat'
    name: string
    number?: number
    initiallyRipe?: boolean
    initiallyOvergrown?: boolean
}

export const farmPlotNameTemplate = [
    '{location}: грядка {number}',
    '{location}: plot {number}',
] as const

export interface FarmSupplyChestDefinition {
    id: string
    locationId: string
    position: Vector2
}

export const FARM_LOCATION_ID = 'map-2-1'
export const ABANDONED_FARM_LOCATION_ID = 'map-1-2'

export const FARM_PLOTS: readonly FarmPlotDefinition[] = defineFarmBeds(
    FARM_LOCATION_ID,
    [
        { x: 488, y: 744 },
        { x: 536, y: 744 },
        { x: 584, y: 744 },
    ]
).map((plot, index) => ({ ...plot, initiallyRipe: index === 0 }))

export const ABANDONED_FARM_PLOTS: readonly FarmPlotDefinition[] =
    defineFarmBeds(ABANDONED_FARM_LOCATION_ID, [
        { x: 616, y: 904 },
        { x: 664, y: 904 },
        { x: 712, y: 904 },
    ]).map((plot) => ({ ...plot, initiallyOvergrown: true }))

function defineFarmBeds(
    locationId: string,
    positions: readonly Vector2[]
): FarmPlotDefinition[] {
    const location = getWorldLocationDefinition(locationId)
    if (location === undefined) {
        throw new Error(`Unknown farm location: ${locationId}`)
    }
    return positions.map((position, index) => ({
        id: `farm_${locationId}_wheat_${String(index + 1)}`,
        locationId,
        position: { ...position },
        crop: 'wheat',
        name: farmPlotNameTemplate[0]
            .replace('{location}', () => location.name)
            .replace('{number}', String(index + 1)),
        number: index + 1,
    }))
}

export const FARM_SUPPLY_CHESTS: readonly FarmSupplyChestDefinition[] = [
    {
        id: `farm_${FARM_LOCATION_ID}_supply_chest`,
        locationId: FARM_LOCATION_ID,
        position: { x: 472, y: 712 },
    },
]
