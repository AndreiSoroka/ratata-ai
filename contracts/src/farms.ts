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

const farmLocation = getWorldLocationDefinition(FARM_LOCATION_ID)
if (farmLocation === undefined) {
    throw new Error(`Unknown farm location: ${FARM_LOCATION_ID}`)
}

const farmBedPositions = [
    { x: 488, y: 744 },
    { x: 536, y: 744 },
    { x: 584, y: 744 },
]

const farmLocationName = farmLocation.name

export const FARM_PLOTS: readonly FarmPlotDefinition[] = farmBedPositions.map(
    (position, index): FarmPlotDefinition => ({
        id: `farm_${FARM_LOCATION_ID}_wheat_${String(index + 1)}`,
        locationId: FARM_LOCATION_ID,
        position: { ...position },
        crop: 'wheat',
        name: farmPlotNameTemplate[0]
            .replace('{location}', () => farmLocationName)
            .replace('{number}', String(index + 1)),
        number: index + 1,
        initiallyRipe: index === 0,
    })
)

export const FARM_SUPPLY_CHESTS: readonly FarmSupplyChestDefinition[] = [
    {
        id: `farm_${FARM_LOCATION_ID}_supply_chest`,
        locationId: FARM_LOCATION_ID,
        position: { x: 472, y: 712 },
    },
]
