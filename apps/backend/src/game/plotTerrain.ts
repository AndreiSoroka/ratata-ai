import {
    type GroundSurface,
    plotCatalog,
    type PlotPiece,
    type PlotSnapshot,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { MapBuildingDefinition } from './mapBuildings'
import type { NavigationService } from './navigation'

export function plotBounds(
    navigation: NavigationService,
    plot: PlotSnapshot,
    piece: PlotPiece
): WorldObjectBounds {
    const { tileWidth, tileHeight } = navigation.grid
    const { width, height } = plotCatalog[piece.kind]
    return {
        x: (plot.x + piece.x) * tileWidth,
        y: (plot.y + piece.y) * tileHeight,
        width: width * tileWidth,
        height: height * tileHeight,
    }
}

export function plotBuilding(
    navigation: NavigationService,
    plot: PlotSnapshot
): MapBuildingDefinition {
    const house = plot.blueprint.house
    if (house === undefined) {
        throw new Error('Missing house for installed roof or entrance lock')
    }
    const { tileWidth, tileHeight } = navigation.grid
    const entry = navigation.tileToWorld({
        x: plot.x + house.doorX,
        y: plot.y + house.y + house.height - 1,
    })
    return {
        id: plot.id,
        name: plot.blueprint.name,
        kind: 'house',
        entry,
        interior: { x: entry.x, y: entry.y - tileHeight },
        bounds: {
            x: (plot.x + house.x) * tileWidth,
            y: (plot.y + house.y) * tileHeight,
            width: house.width * tileWidth,
            height: house.height * tileHeight,
        },
    }
}

export function plotInterior(
    navigation: NavigationService,
    plot: PlotSnapshot
): WorldObjectBounds {
    const { bounds } = plotBuilding(navigation, plot)
    const { tileWidth, tileHeight } = navigation.grid
    return {
        x: bounds.x + tileWidth,
        y: bounds.y + tileHeight,
        width: bounds.width - 2 * tileWidth,
        height: bounds.height - 2 * tileHeight,
    }
}

function soundSurface(
    plot: PlotSnapshot,
    piece: PlotPiece
): GroundSurface | undefined {
    switch (piece.kind) {
        case 'farm':
            return 'dirt'
        case 'path':
            return 'stone'
        case 'floor':
        case 'entrance':
            return plot.blueprint.house?.stone === true ? 'stone' : 'wood'
        default:
            return undefined
    }
}

/** Preserve the authored soil and sounds when an installed piece is removed. */
export class PlotTerrain {
    private readonly reservations = new Map<string, number[]>()
    private readonly originals = new Map<string, GroundSurface[]>()
    private readonly blockers = new Map<number, number>()
    private readonly speech = new Set<number>()

    public constructor(private readonly navigation: NavigationService) {
        const { grid } = navigation
        if (grid.plantable !== undefined) {
            grid.plantable = grid.plantable.slice()
        }
        grid.surfaces =
            grid.surfaces?.slice() ??
            Array<GroundSurface>(grid.width * grid.height).fill('grass')
        for (const cell of grid.speechTransparent ?? []) {
            this.speech.add(cell)
        }
        grid.speechTransparent = this.speech
    }

    public reserve(plot: PlotSnapshot): void {
        const { plantable, tileWidth, tileHeight } = this.navigation.grid
        this.navigation.terrain.replace(plot.id, {
            x: plot.marker.x - tileWidth / 2,
            y: plot.marker.y - tileHeight,
            width: tileWidth,
            height: tileHeight * 1.25,
        })
        if (plantable === undefined || this.reservations.has(plot.id)) {
            return
        }
        const cells = this.navigation
            .cellsInBounds({
                x: plot.x * tileWidth,
                y: plot.y * tileHeight,
                width: plot.blueprint.width * tileWidth,
                height: plot.blueprint.height * tileHeight,
            })
            .filter((index) => plantable[index] === true)
        for (const index of cells) {
            plantable[index] = false
        }
        this.reservations.set(plot.id, cells)
    }

    public release(plot: PlotSnapshot): void {
        this.navigation.terrain.replace(plot.id)
        const { plantable } = this.navigation.grid
        if (plantable !== undefined) {
            for (const index of this.reservations.get(plot.id) ?? []) {
                plantable[index] = true
            }
        }
        this.reservations.delete(plot.id)
    }

    public change(
        plot: PlotSnapshot,
        piece: PlotPiece,
        install: boolean
    ): void {
        const bounds = plotBounds(this.navigation, plot, piece)
        const cells = this.navigation.cellsInBounds(bounds)
        const key = plot.id + ':' + piece.id
        if (install) {
            const footprint =
                piece.kind === 'foundation' || piece.kind === 'roof'
                    ? plotBuilding(this.navigation, plot).bounds
                    : bounds
            this.navigation.terrain.replace(key, footprint)
        } else {
            this.navigation.terrain.replace(key)
        }
        const surface = soundSurface(plot, piece)
        if (surface !== undefined) {
            this.changeSurface(key, cells, surface, install)
        }
        if (plotCatalog[piece.kind].solid) {
            const furniture = [
                'bed',
                'table',
                'bench',
                'shelf',
                'dresser',
                'barrel',
                'crate',
                'jar',
                'tub',
                'chest',
            ].includes(piece.kind)
            for (const index of cells) {
                this.changeBlocker(index, install, furniture)
            }
        }
    }

    private changeBlocker(
        index: number,
        install: boolean,
        furniture: boolean
    ): void {
        const count = (this.blockers.get(index) ?? 0) + (install ? 1 : -1)
        if (count > 0) {
            this.blockers.set(index, count)
        } else {
            this.blockers.delete(index)
        }
        if (furniture) {
            if (install) {
                this.speech.add(index)
            } else {
                this.speech.delete(index)
            }
        }
        if (count === 0 || (count === 1 && install)) {
            this.navigation.setPlotObstacle(index, install)
        }
    }

    private changeSurface(
        id: string,
        cells: number[],
        surface: GroundSurface,
        install: boolean
    ): void {
        const surfaces = this.navigation.grid.surfaces
        if (surfaces === undefined) {
            return
        }
        if (install) {
            this.originals.set(
                id,
                cells.map((index) => surfaces[index] ?? 'grass')
            )
            for (const cell of cells) {
                surfaces[cell] = surface
            }
        } else {
            const original = this.originals.get(id)
            cells.forEach((cell, i) => {
                surfaces[cell] = original?.[i] ?? 'grass'
            })
            this.originals.delete(id)
        }
    }
}
