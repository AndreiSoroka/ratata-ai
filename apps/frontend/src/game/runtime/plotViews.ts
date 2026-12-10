import {
    compilePlot,
    type PlotArt,
    plotCells,
    plotCoverArt,
    type PlotPiece,
    plotPieceArt,
    type PlotSnapshot,
    type Vector2,
} from '@my-game-ratata/contracts'
import { Actor, Canvas, type Engine, vec } from 'excalibur'

import { builtPlotEntrance } from './buildingEntrances'
import { BuildingViews } from './buildingViews'
import type { MapBuilding } from './mapBuildings'
import type { FootstepMap } from './mapSurfaces'
import { drawPlotPiece, drawPlotTiles } from './plotPreview'
import type { RenderedTiledMap } from './tiledMap'
import type { LoadedTileset } from './tiledMapAssets'

interface SiteView {
    revision: number
    count: number
    actors: Actor[]
    building?: MapBuilding
    paused: boolean
    complete: boolean
}

/** Authored and completed roofs use one visibility rule. A construction site
 * only contributes the individual pieces the server has already installed. */
export class PlotViews {
    public readonly buildings: BuildingViews
    private readonly sites = new Map<string, SiteView>()
    private map?: RenderedTiledMap
    private readonly surfaces = new Map<number, FootstepMap['surfaces'][number]>()

    public constructor(private readonly engine: Engine) {
        this.buildings = new BuildingViews(engine)
    }

    public setMap(map: RenderedTiledMap): void {
        this.dispose()
        this.map = map
        this.buildings.setBuildings(map.buildings)
    }

    public dispose(): void {
        for (const site of this.sites.values()) for (const actor of site.actors) actor.kill()
        this.sites.clear()
        this.restoreSurfaces()
        this.buildings.setBuildings([])
        delete this.map
    }

    public update(player: Vector2 | undefined, plots: readonly PlotSnapshot[] = []): void {
        const map = this.map
        if (!map) return
        const active = new Set(plots.map(({ id }) => id))
        let changed = false
        for (const [id, site] of this.sites) {
            if (active.has(id)) continue
            for (const actor of site.actors) actor.kill()
            this.sites.delete(id)
            changed = true
        }
        for (const plot of plots) {
            const old = this.sites.get(plot.id)
            if (siteMatches(old, plot)) continue
            if (old) for (const actor of old.actors) actor.kill()
            this.sites.set(plot.id, this.createSite(plot, map.plotTilesets ?? [], old))
            changed = true
        }
        if (changed) {
            this.updateSurfaces(map.footsteps, plots)
            const roofs = [...this.sites.values()].flatMap((site) =>
                site.building ? [site.building] : []
            )
            this.buildings.setBuildings([...map.buildings, ...roofs])
        }
        this.buildings.update(player)
    }

    private restoreSurfaces(): void {
        if (this.map) {
            for (const [cell, surface] of this.surfaces) this.map.footsteps.surfaces[cell] = surface
        }
        this.surfaces.clear()
    }

    private updateSurfaces(map: FootstepMap, plots: readonly PlotSnapshot[]): void {
        this.restoreSurfaces()
        for (const plot of plots) {
            for (const piece of plot.built) {
                if (!['floor', 'entrance', 'path', 'farm'].includes(piece.kind)) continue
                const surface =
                    piece.kind === 'farm'
                        ? 'dirt'
                        : piece.kind === 'path' || plot.blueprint.house?.stone
                          ? 'stone'
                          : 'wood'
                for (const point of plotCells(piece)) {
                    const cell = (plot.y + point.y) * map.width + plot.x + point.x
                    this.surfaces.set(cell, map.surfaces[cell] ?? 'grass')
                    map.surfaces[cell] = surface
                }
            }
        }
    }

    private createSite(
        plot: PlotSnapshot,
        tilesets: readonly LoadedTileset[],
        old?: SiteView
    ): SiteView {
        const { blueprint, x, y, marker, built, revision, paused, complete } = plot
        const actors: Actor[] = []
        const add = (graphic: Canvas, left: number, top: number, z: number) => {
            const actor = new Actor({
                anchor: vec(0, 0),
                pos: vec(left, top),
                z,
                width: graphic.width,
                height: graphic.height,
            })
            actor.graphics.use(graphic)
            this.engine.add(actor)
            actors.push(actor)
        }
        const ground: PlotPiece[] = []
        for (const piece of built) {
            if (groundPieces.has(piece.kind)) {
                ground.push(piece)
                continue
            }
            const art = plotPieceArt(piece, blueprint)
            if (!art.tiles.length) continue
            const px = (x + piece.x) * 16,
                py = (y + piece.y) * 16
            const graphic = propGraphic(art, tilesets)
            add(graphic, px, py, py + graphic.height - 2)
        }
        add(groundGraphic(plot, ground, tilesets), x * 16, y * 16, -90)
        add(siteSign(plot), marker.x - 8, marker.y - 16, marker.y + 3)
        const existing = old?.revision === revision ? old.building : undefined
        const building = existing ?? plotBuilding(plot, tilesets)
        return {
            revision,
            count: built.length,
            paused,
            complete,
            actors,
            ...(building && { building }),
        }
    }
}

function siteMatches(site: SiteView | undefined, plot: PlotSnapshot): boolean {
    if (!site) return false
    return (
        site.revision === plot.revision &&
        site.count === plot.built.length &&
        site.complete === plot.complete &&
        site.paused === plot.paused
    )
}

const groundPieces = new Set([
    'foundation',
    'floor',
    'wall',
    'window',
    'entrance',
    'door',
    'partition',
    'passage',
    'farm',
    'path',
])

function groundGraphic(
    plot: PlotSnapshot,
    pieces: PlotPiece[],
    tilesets: readonly LoadedTileset[]
): Canvas {
    const { blueprint, complete } = plot
    return new Canvas({
        width: blueprint.width * 16,
        height: blueprint.height * 16,
        cache: true,
        smoothing: false,
        draw(ctx) {
            for (const piece of pieces) {
                if (piece.kind === 'foundation' && blueprint.house) {
                    const { x, y, width, height } = blueprint.house
                    ctx.strokeStyle = '#806956'
                    ctx.lineWidth = 4
                    ctx.strokeRect(x * 16 + 2, y * 16 + 2, width * 16 - 4, height * 16 - 4)
                } else {
                    drawPlotPiece(ctx, tilesets, blueprint, piece)
                }
            }
            if (!complete) {
                ctx.strokeStyle = '#ffdfa3ba'
                ctx.lineWidth = 1
                ctx.setLineDash([4, 4])
                ctx.strokeRect(0.5, 0.5, blueprint.width * 16 - 1, blueprint.height * 16 - 1)
            }
        },
    })
}

function propGraphic(art: PlotArt, tilesets: readonly LoadedTileset[]): Canvas {
    return new Canvas({
        width: art.columns * 16,
        height: (art.tiles.length / art.columns) * 16,
        smoothing: false,
        cache: true,
        draw: (context) => drawPlotTiles(context, tilesets, art),
    })
}

function plotBuilding(
    plot: PlotSnapshot,
    tilesets: readonly LoadedTileset[]
): MapBuilding | undefined {
    const entry = builtPlotEntrance(plot)
    const house = plot.blueprint.house
    if (!entry || !house) return
    const cover = document.createElement('canvas')
    cover.width = entry.bounds.width
    cover.height = entry.bounds.height
    const context = cover.getContext('2d')
    if (context)
        drawPlotTiles(context, tilesets, {
            tiles: plotCoverArt(plot.blueprint),
            columns: house.width,
        })
    return { ...entry.bounds, id: entry.id, name: entry.name, entry: entry.entry, cover }
}

function siteSign(plot: PlotSnapshot): Canvas {
    const progress = plot.built.length / Math.max(1, compilePlot(plot.blueprint).length)
    return new Canvas({
        width: 16,
        height: 20,
        smoothing: false,
        cache: true,
        draw(ctx) {
            ctx.fillStyle = '#37281c'
            ctx.fillRect(6, 9, 4, 11)
            ctx.fillRect(0, 2, 16, 12)
            ctx.fillStyle = '#ab7544'
            ctx.fillRect(7, 11, 2, 8)
            ctx.fillRect(1, 3, 14, 10)
            ctx.fillStyle = '#ebc38e'
            ctx.fillRect(1, 3, 14, 1)
            ctx.fillStyle = '#37281c'
            ctx.fillRect(2, 9, 12, 3)
            ctx.fillStyle = plot.paused ? '#e97f5d' : '#ecda9d'
            ctx.fillRect(3, 10, Math.round(progress * 10), 1)
            ctx.fillRect(5, 5, 6, 1)
            ctx.fillRect(4, 6, 8, 1)
            ctx.fillRect(6, 7, 4, 1)
        },
    })
}
