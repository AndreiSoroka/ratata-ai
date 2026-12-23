import {
    compilePlot,
    type PlotBlueprint,
    plotCells,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import { tileInBounds } from '../../../../contracts/src/mapTilePlacement'
import type { AdventureService } from './adventure'
import type { Site } from './constructionSite'
import type { NavigationService } from './navigation'
import { isInsideTravelZone } from './travelZone'
import type { LocationState } from './worldLocations'

export interface Area extends Vector2 {
    locationId: string
    blueprint: PlotBlueprint
}
export function inside(area: Area, x: number, y: number) {
    return (
        x >= area.x &&
        y >= area.y &&
        x < area.x + area.blueprint.width &&
        y < area.y + area.blueprint.height
    )
}
export function cellKey(nav: NavigationService, world: Vector2) {
    const tile = nav.worldToTile(world)
    return tile.y * nav.grid.width + tile.x
}
export function plannedCells(nav: NavigationService, area: Area) {
    const required = new Set<number>()
    for (const piece of compilePlot(area.blueprint)) {
        for (const p of plotCells(piece)) {
            required.add((area.y + p.y) * nav.grid.width + area.x + p.x)
        }
    }
    return required
}
function protectedCells(nav: NavigationService) {
    const { grid } = nav
    const cells = new Set<number>(grid.roads)
    for (const bounds of grid.plotPlacementObstacles ?? []) {
        addBounds(cells, nav, bounds)
    }
    for (const point of grid.landmarks ?? []) {
        cells.add(cellKey(nav, point.position))
    }
    addEncounters(cells, nav)
    return cells
}
function addEncounters(cells: Set<number>, nav: NavigationService) {
    const { grid } = nav
    for (const grave of grid.encounters?.graves ?? []) {
        cells.add(cellKey(nav, grave.position))
    }
    for (const pos of grid.encounters?.slimeHabitats ?? []) {
        cells.add(cellKey(nav, pos))
    }
    const refuge = grid.encounters?.ashRefuge
    if (refuge !== undefined) {
        cells.add(cellKey(nav, refuge.home))
    }
    for (const passage of grid.dungeonPassages ?? []) {
        cells.add(cellKey(nav, passage.arrival))
    }
}
function addBounds(
    cells: Set<number>,
    nav: NavigationService,
    bounds: WorldObjectBounds
) {
    for (const i of nav.cellsInBounds(bounds)) {
        cells.add(i)
    }
}
function addMovable(
    cells: Set<number>,
    ctx: GroundCheck,
    interactions: number[][]
) {
    const {
        location: { navigation: nav, inventory },
        area,
        adventure,
        now,
        editing,
    } = ctx
    const owned = (id: string) =>
        editing !== undefined && id.startsWith(editing.plot.id + ':')
    for (const farm of adventure.farmSnapshot(area.locationId, now)) {
        if (owned(farm.id)) {
            continue
        }
        const key = cellKey(nav, farm.position)
        for (let y = -1; y <= 1; y++) {
            for (let x = -1; x <= 1; x++) {
                cells.add(key + y * nav.grid.width + x)
            }
        }
    }
    for (const chest of inventory.snapshotChests(now)) {
        if (owned(chest.id)) {
            continue
        }
        const point = cellKey(nav, chest.position)
        cells.add(point)
        interactions.push(
            chest.bounds === undefined
                ? [point]
                : nav.cellsInBounds(chest.bounds)
        )
        if (chest.bounds !== undefined) {
            addBounds(cells, nav, chest.bounds)
        }
    }
}
function resources(ctx: GroundCheck, interactions: number[][]) {
    const nav = ctx.location.navigation
    const cells = new Set<number>()
    const vegetation = new Map<number, VegetationBlocker>()
    for (const node of ctx.adventure.resourceSnapshot(ctx.area.locationId)) {
        if (node.phase === 'removed') {
            continue
        }
        const bounds = node.matureBounds ?? node.bounds ?? node.collisionBounds
        const point = cellKey(nav, node.position)
        const occupied = bounds === undefined ? [] : nav.cellsInBounds(bounds)
        occupied.push(point)
        for (const cell of occupied) {
            cells.add(cell)
            if (node.source === 'tree') {
                vegetation.set(cell, node.phase === 'stump' ? 'stump' : 'tree')
            }
        }
        const footprint = node.collisionBounds ?? node.bounds
        interactions.push(
            footprint === undefined ? [point] : nav.cellsInBounds(footprint)
        )
    }
    for (const item of ctx.location.inventory.snapshotItems()) {
        cells.add(cellKey(nav, item.position))
    }
    return { cells, vegetation }
}

type VegetationBlocker = 'tree' | 'stump'
const blockerPriority = ['road', 'plot', 'marker', 'tree', 'stump'] as const
type GroundBlocker = (typeof blockerPriority)[number] | 'obstacle'

function groundBlocker(
    roads: ReadonlySet<number> | undefined,
    markers: ReadonlySet<number>,
    cell: number,
    overlapsPlot: boolean,
    vegetation: VegetationBlocker | undefined
): GroundBlocker {
    if (roads?.has(cell) === true) {
        return 'road'
    }
    if (overlapsPlot) {
        return 'plot'
    }
    if (markers.has(cell)) {
        return 'marker'
    }
    return vegetation ?? 'obstacle'
}

export interface GroundCheck {
    location: LocationState
    area: Area
    others: Site[]
    editing: Site | undefined
    adventure: AdventureService
    now: number
}
export function blockedGround(ctx: GroundCheck) {
    const {
        area,
        location: { navigation: nav },
        others,
    } = ctx
    const { grid } = nav
    const fixed = protectedCells(nav)
    const interactions: number[][] = []
    addMovable(fixed, ctx, interactions)
    const { cells: natural, vegetation } = resources(ctx, interactions)
    const required = plannedCells(nav, area)
    const blocked: Vector2[] = []
    const blockers = new Set<GroundBlocker>()
    const markers = new Set(others.map(({ plot }) => cellKey(nav, plot.marker)))
    for (const marker of markers) {
        fixed.add(marker)
    }
    for (let y = 0; y < area.blueprint.height; y++) {
        for (let x = 0; x < area.blueprint.width; x++) {
            const tile = { x: x + area.x, y: y + area.y }
            const key = tile.y * grid.width + tile.x
            const overlapsPlot = others.some((s) =>
                inside(s.plot, tile.x, tile.y)
            )
            const overlapsResource = required.has(key) && natural.has(key)
            if (
                overlapsPlot ||
                overlapsResource ||
                plotGroundBlocks(ctx, tile, key, fixed, natural)
            ) {
                blocked.push({ x, y })
                if (tileInBounds(grid, tile)) {
                    blockers.add(
                        groundBlocker(
                            grid.roads,
                            markers,
                            key,
                            overlapsPlot,
                            overlapsResource ? vegetation.get(key) : undefined
                        )
                    )
                }
            }
        }
    }
    const blocker: GroundBlocker =
        blockerPriority.find((reason) => blockers.has(reason)) ?? 'obstacle'
    return { blocked, blocker, fixed, interactions }
}

function plotGroundBlocks(
    ctx: GroundCheck,
    tile: Vector2,
    key: number,
    fixed: ReadonlySet<number>,
    natural: ReadonlySet<number>
): boolean {
    const { navigation } = ctx.location
    return (
        fixed.has(key) ||
        navigation.grid.baseSolid?.[key] === true ||
        passageOrEdge(navigation, tile) ||
        (ctx.editing === undefined &&
            navigation.isSolidTile(tile) &&
            !natural.has(key))
    )
}

function passageOrEdge(nav: NavigationService, tile: Vector2) {
    const { grid } = nav
    return (
        tile.x < 4 ||
        tile.y < 4 ||
        tile.x >= grid.width - 4 ||
        tile.y >= grid.height - 4 ||
        grid.dungeonPassages?.some((p) =>
            isInsideTravelZone(nav.tileToWorld(tile), p)
        ) === true
    )
}
