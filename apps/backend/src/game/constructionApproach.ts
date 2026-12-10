import {
    plotCatalog,
    plotCells,
    type PlotPiece,
    type PlotSnapshot,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { cellKey } from './plotGround'
import type { LocationState } from './worldLocations'

function cells(plot: PlotSnapshot, piece: PlotPiece) {
    return plotCells(piece).map((p) => ({ x: plot.x + p.x, y: plot.y + p.y }))
}
export function blocksMovement(piece: PlotPiece) {
    return (
        plotCatalog[piece.kind].solid ||
        piece.kind === 'entrance' ||
        piece.kind === 'door'
    )
}
export function occupied(
    plot: PlotSnapshot,
    piece: PlotPiece,
    location: LocationState,
    characters: Iterable<GameCharacter>,
    now: number,
    ignore?: GameCharacter
) {
    if (!blocksMovement(piece)) {
        return false
    }
    const { inventory, navigation: nav } = location
    const footprint = new Set(
        cells(plot, piece).map((p) => p.y * nav.grid.width + p.x)
    )
    const inside = (p: Vector2) => footprint.has(cellKey(nav, p))
    for (const actor of characters) {
        if (
            actor !== ignore &&
            actor.locationId === plot.locationId &&
            inside(actor.position)
        ) {
            return true
        }
    }
    if (inventory.snapshotItems().some((item) => inside(item.position))) {
        return true
    }
    return inventory
        .snapshotChests(now)
        .some(
            (item) =>
                !item.id.startsWith(plot.id + ':') &&
                (inside(item.position) ||
                    (item.bounds !== undefined &&
                        nav
                            .cellsInBounds(item.bounds)
                            .some((id) => footprint.has(id))))
        )
}
function workCells(
    nav: NavigationService,
    plot: PlotSnapshot,
    piece: PlotPiece
) {
    const h = plot.blueprint.house
    const points = cells(plot, piece)
    if (h === undefined || piece.kind !== 'roof') {
        return points
    }
    const x = plot.x + h.x,
        y = plot.y + h.y
    // Builders can finish the roof at the entrance if a cliff blocks the corner.
    return nav.isSolidTile({ x: x - 1, y }) && nav.isSolidTile({ x, y: y - 1 })
        ? [{ x: plot.x + h.doorX, y: y + h.height - 1 }]
        : points
}
export function adjacent(
    nav: NavigationService,
    actor: GameCharacter,
    plot: PlotSnapshot,
    piece: PlotPiece
) {
    const tile = nav.worldToTile(actor.position)
    return workCells(nav, plot, piece).some((p) => {
        const d = Math.abs(p.x - tile.x) + Math.abs(p.y - tile.y)
        if (d > 1 || (d === 0 && blocksMovement(piece))) {
            return false
        }
        const center = nav.tileToWorld(p)
        return (
            distance(center, actor.position) <=
                Math.max(nav.grid.tileWidth, nav.grid.tileHeight) * 1.5 &&
            (piece.kind === 'roof' ||
                piece.kind === 'lock' ||
                nav.hasLineOfSight(actor.position, center))
        )
    })
}

export function workPath(
    nav: NavigationService,
    actor: GameCharacter,
    plot: PlotSnapshot,
    piece: PlotPiece
) {
    if (adjacent(nav, actor, plot, piece)) {
        return []
    }
    const footprint = workCells(nav, plot, piece)
    const options = footprint.flatMap(({ x, y }) => [
        { x: x - 1, y },
        { x: x + 1, y },
        { x, y: y - 1 },
        { x, y: y + 1 },
    ])
    const candidates = options
        .filter(
            (tile) =>
                !nav.isSolidTile(tile) &&
                !footprint.some((p) => p.x === tile.x && p.y === tile.y)
        )
        .map((tile) => nav.tileToWorld(tile))
        .sort(
            (a, b) => distance(a, actor.position) - distance(b, actor.position)
        )
    for (const candidate of candidates) {
        const path = nav.findPathWorld(actor.position, candidate, true)
        if (path.length > 0) {
            return path
        }
    }
    return undefined
}
