import type { PlotSnapshot, Vector2, WorldObjectBounds } from '@my-game-ratata/contracts'

import { tLocalized } from '@/shared/lib/i18n'

import type { MapBuilding } from './mapBuildings'

/** Public authored exterior landmarks, without render assets or interior inhabitants. */
export interface BuildingEntrance {
    id: string
    name: string
    entry: Vector2
    bounds: WorldObjectBounds
}

export class BuildingEntrances {
    private locationId: string | undefined
    private entrances: (BuildingEntrance & Pick<MapBuilding, 'nameMessage'>)[] = []

    public replace(locationId: string, buildings: readonly MapBuilding[]): void {
        this.locationId = locationId
        this.entrances = buildings.map((building) => ({
            id: building.id,
            name: building.name,
            ...(building.nameMessage === undefined ? {} : { nameMessage: building.nameMessage }),
            entry: { ...building.entry },
            bounds: {
                x: building.x,
                y: building.y,
                width: building.width,
                height: building.height,
            },
        }))
    }

    public read(
        locationId: string | undefined,
        plots: readonly PlotSnapshot[] = []
    ): BuildingEntrance[] {
        if (locationId !== this.locationId) return []
        const authored = this.entrances.map(({ nameMessage, ...building }) => ({
            ...building,
            name: tLocalized(nameMessage, building.name),
            entry: { ...building.entry },
            bounds: { ...building.bounds },
        }))
        return authored.concat(
            plots.flatMap((plot) => {
                const entry = plot.locationId === locationId ? builtPlotEntrance(plot) : undefined
                return entry ? [entry] : []
            })
        )
    }

    public clear(): void {
        this.locationId = undefined
        this.entrances = []
    }
}

export function builtPlotEntrance(plot: PlotSnapshot): BuildingEntrance | undefined {
    const { house, name } = plot.blueprint
    if (!house || !plot.built.some((piece) => piece.kind === 'roof')) return
    const x = (plot.x + house.x) * 16
    const y = (plot.y + house.y) * 16
    const height = house.height * 16
    return {
        id: plot.id,
        name,
        bounds: { x, y, width: house.width * 16, height },
        entry: { x: (plot.x + house.doorX) * 16 + 8, y: y + height - 8 },
    }
}
