import {
    compilePlot,
    plotCatalog,
    plotCells,
    type PlotPiece,
    type Vector2,
    WORLD_OBJECT_INTERACTION_RANGE,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { type Area, cellKey, type GroundCheck, inside } from './plotGround'

export function inReach(
    nav: NavigationService,
    actor: GameCharacter,
    point: Vector2
) {
    return (
        distance(actor.position, point) <= WORLD_OBJECT_INTERACTION_RANGE &&
        nav.hasLineOfSight(actor.position, point)
    )
}
export function findMarker(
    ctx: GroundCheck,
    actor: GameCharacter,
    fixed: Set<number>
) {
    const {
        area,
        location: { navigation: nav },
        others,
    } = ctx
    const {
        x,
        y,
        blueprint: { width, height },
    } = area
    const tiles: Vector2[] = []
    for (let i = x; i < x + width; i++) {
        tiles.push({ x: i, y: y - 1 }, { x: i, y: y + height })
    }
    for (let j = y; j < y + height; j++) {
        tiles.push({ x: x - 1, y: j }, { x: x + width, y: j })
    }
    return tiles
        .filter(
            (t) =>
                !nav.isSolidTile(t) &&
                !others.some((s) => inside(s.plot, t.x, t.y))
        )
        .map((t) => nav.tileToWorld(t))
        .filter((p) => !fixed.has(cellKey(nav, p)) && inReach(nav, actor, p))
        .sort(
            (a, b) => distance(a, actor.position) - distance(b, actor.position)
        )[0]
}
function flood(width: number, solid: boolean[], start: number) {
    const seen = new Uint8Array(solid.length)
    const queue = [start]
    seen[start] = 1
    for (const key of queue) {
        for (const next of [key + 1, key - 1, key + width, key - width]) {
            if (
                solid[next] !== false ||
                seen[next] !== 0 ||
                (Math.abs(next - key) === 1 &&
                    Math.floor(next / width) !== Math.floor(key / width))
            ) {
                continue
            }
            seen[next] = 1
            queue.push(next)
        }
    }
    return seen
}
function overlay(
    solid: boolean[],
    width: number,
    area: Area,
    parts: PlotPiece[],
    block: boolean
) {
    for (const piece of parts) {
        if (
            !plotCatalog[piece.kind].solid &&
            piece.kind !== 'door' &&
            piece.kind !== 'entrance'
        ) {
            continue
        }
        for (const cell of plotCells(piece)) {
            solid[(cell.y + area.y) * width + cell.x + area.x] =
                block && plotCatalog[piece.kind].solid
        }
    }
}
/** Compare reachable terrain before and after all outstanding walls, including other claims. */
export function preservesAccess(
    ctx: GroundCheck,
    marker: Vector2,
    interactions: number[][]
) {
    const {
        area,
        location: { navigation: nav },
        editing,
        others,
    } = ctx
    const { width } = nav.grid
    const solid = nav.grid.solid.slice()
    if (editing !== undefined) {
        overlay(solid, width, area, editing.plot.built, false)
    }
    for (const { plot } of others) {
        overlay(
            solid,
            width,
            plot,
            plot.paused ? plot.built : compilePlot(plot.blueprint),
            true
        )
    }
    const start = cellKey(nav, marker)
    const before = flood(width, solid, start)
    overlay(solid, width, area, compilePlot(area.blueprint), true)
    const after = flood(width, solid, start)
    for (let i = 0; i < before.length; i++) {
        if (before[i] === 1 && solid[i] === false && after[i] === 0) {
            return false
        }
    }
    if (
        interactions.some(
            (cells) =>
                accessible(cells, width, before) &&
                !accessible(cells, width, after)
        )
    ) {
        return false
    }
    return area.blueprint.pieces.every((p) => {
        if (['window', 'partition', 'fence'].includes(p.kind)) {
            return true
        }
        const cells = plotCells(p).map(
            (cell) => (cell.y + area.y) * width + area.x + cell.x
        )
        return accessible(cells, width, after)
    })
}

function accessible(cells: number[], width: number, reached: Uint8Array) {
    return cells.some(
        (k) =>
            reached[k] === 1 ||
            reached[k - width] === 1 ||
            reached[k + width] === 1 ||
            (k % width !== 0 && reached[k - 1] === 1) ||
            (k % width !== width - 1 && reached[k + 1] === 1)
    )
}
