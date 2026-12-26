import type {
    AdventureResourceNode,
    PlotSnapshot,
    Vector2,
    ViewportBounds,
    WorldObjectBounds,
    WorldObjectSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { interactionApproachPoints, plotCatalog } from '@my-game-ratata/contracts'

import type { DungeonRaisedSurface } from './mapDungeonArt'
import type { DungeonMasonry } from './mapDungeonMasonry'
import { WorldInterestCache } from './worldInterest'

export interface MapVisibility {
    width: number
    height: number
    tileWidth: number
    tileHeight: number
    solid: boolean[]
    dungeonMasonry?: DungeonMasonry
    dungeonColumnFootprints?: ReadonlyMap<number, WorldObjectBounds>
    dungeonRaisedSurfaces?: readonly DungeonRaisedSurface[]
    resourceBase?: boolean[]
    obstacleSignature?: string
    resourceInterest?: WorldInterestCache<AdventureResourceNode>
}
interface VisibilitySource {
    width: number
    height: number
    tilewidth: number
    tileheight: number
    layers: {
        type: string
        name: string
        data?: number[]
        properties?: { name: string; value: unknown }[]
    }[]
}

/** Read collision metadata once when the map loads, independently of visible atlas layers. */
export function readMapVisibility(map: VisibilitySource): MapVisibility {
    const solid = Array.from({ length: map.width * map.height }, () => false)
    for (const layer of map.layers) {
        if (layer.type !== 'tilelayer' || !layer.data) continue
        if (
            layer.name !== 'Fence' &&
            !layer.properties?.some(
                (property) => property.name === 'solid' && property.value === true
            )
        )
            continue
        layer.data.forEach((gid, index) => {
            if (gid !== 0 && index < solid.length) solid[index] = true
        })
    }
    const resourceCells =
        map.layers.find((layer) => layer.name === 'Resource collision')?.data ?? []
    return {
        width: map.width,
        height: map.height,
        tileWidth: map.tilewidth,
        tileHeight: map.tileheight,
        solid,
        resourceBase: solid.map((blocked, index) => blocked && !resourceCells[index]),
    }
}

/** The delta decoder shares unchanged branches. Never retain a whole snapshot for this check. */
export function createObstacleUpdater(map: MapVisibility) {
    let previous:
        | {
              nodes?: readonly AdventureResourceNode[]
              viewBounds?: ViewportBounds
              objects?: readonly WorldObjectSnapshot[]
              plots?: readonly PlotSnapshot[]
          }
        | undefined
    return ({ adventure, viewBounds, plots }: WorldSnapshot): boolean => {
        const nodes = adventure?.resourceNodes
        const objects = adventure?.worldObjects
        // Dungeon reveals invalidate the signature even when the dynamic objects are unchanged.
        if (
            previous &&
            map.obstacleSignature !== undefined &&
            previous.nodes === nodes &&
            previous.viewBounds === viewBounds &&
            previous.objects === objects &&
            previous.plots === plots
        )
            return false
        previous = { nodes, viewBounds, objects, plots }
        return updateObstacleVisibility(map, nodes ?? [], viewBounds, objects, plots)
    }
}

/** Mirrors server-authored resources and doors for visibility and owner motion. */
export function updateObstacleVisibility(
    map: MapVisibility,
    nodes: readonly AdventureResourceNode[],
    viewBounds?: ViewportBounds,
    objects: readonly WorldObjectSnapshot[] = [],
    plots: readonly PlotSnapshot[] = []
): boolean {
    map.resourceInterest ??= new WorldInterestCache<AdventureResourceNode>()
    const sources = map.resourceInterest.update(
        nodes.filter((node) => node.source !== undefined),
        viewBounds
    ).nodes
    const blockedDoors = objects.filter(
        (object) => object.kind === 'door' && object.door && object.door.state !== 'open'
    )
    const signature = JSON.stringify([
        sources.map((node) => [node.id, node.phase, node.collisionBounds]),
        blockedDoors.map((door) => door.bounds),
        plots.map((plot) => [plot.id, plot.revision, plot.built.length]),
    ])
    if (signature === map.obstacleSignature) return false
    map.obstacleSignature = signature
    map.resourceBase ??= map.solid.slice()
    map.solid = map.resourceBase.slice()
    for (const node of sources) {
        if (node.collisionBounds) markObstacle(map, node.collisionBounds)
    }
    for (const door of blockedDoors) markObstacle(map, door.bounds)
    for (const plot of plots) {
        for (const piece of plot.built) {
            const { solid, width, height } = plotCatalog[piece.kind]
            if (solid)
                markObstacle(map, {
                    x: (plot.x + piece.x) * map.tileWidth,
                    y: (plot.y + piece.y) * map.tileHeight,
                    width: width * map.tileWidth,
                    height: height * map.tileHeight,
                })
        }
    }
    return true
}

function markObstacle(map: MapVisibility, bounds: WorldObjectBounds): void {
    const top = Math.max(0, Math.floor(bounds.y / map.tileHeight))
    const bottom = Math.min(map.height, Math.ceil((bounds.y + bounds.height) / map.tileHeight))
    const left = Math.max(0, Math.floor(bounds.x / map.tileWidth))
    const right = Math.min(map.width, Math.ceil((bounds.x + bounds.width) / map.tileWidth))
    for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
            map.solid[y * map.width + x] = true
        }
    }
}

export function mapHasLineOfSight(map: MapVisibility, from: Vector2, to: Vector2): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8))
    for (let index = 1; index <= steps; index += 1) {
        const x = Math.floor((from.x + ((to.x - from.x) * index) / steps) / map.tileWidth)
        const y = Math.floor((from.y + ((to.y - from.y) * index) / steps) / map.tileHeight)
        if (x < 0 || y < 0 || x >= map.width || y >= map.height || map.solid[y * map.width + x])
            return false
    }
    return true
}

/** Reach a clear exterior edge of solid props; point targets require a clear ray to their position. */
export function interactionHasLineOfSight(
    map: MapVisibility,
    from: Vector2,
    position: Vector2,
    bounds?: WorldObjectBounds,
    range = 48,
    interactionAreas?: readonly WorldObjectBounds[]
): boolean {
    if (!mapHasLineOfSight(map, from, from)) return false
    const reachable = (point: Vector2): boolean =>
        Math.hypot(point.x - from.x, point.y - from.y) <= range &&
        mapHasLineOfSight(map, from, point)
    if (!bounds) return reachable(position)
    return interactionApproachPoints(from, interactionAreas ?? [bounds]).some(reachable)
}
