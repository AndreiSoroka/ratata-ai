import type {
    AdventureResourceNode,
    CartographySurfaceDrawing,
    Vector2,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'

import { cartographyCell } from './cartographySurface'
import type { NavigationService } from './navigation'
import type { TiledMap } from './navigationGrid'
import { travelZoneBounds } from './travelZone'

const occupiedLayers = new Set([
    'Bridges',
    'Flowers and rubble',
    'Ruins',
    'Trees and landmarks',
    'Building covers',
    'Fence',
    'Collision',
    'Resource collision',
])

function cover(
    mask: Uint8Array,
    navigation: NavigationService,
    bounds: WorldObjectBounds
) {
    for (const cell of navigation.cellsInBounds(bounds)) {
        mask[cell] = 1
    }
}

// Full visual footprints matter here, including canopies and other walkable art.
export function authoredGround(
    navigation: NavigationService,
    map: TiledMap,
    drawing: CartographySurfaceDrawing,
    plants: readonly AdventureResourceNode[]
): Uint8Array {
    const { grid } = navigation
    const blocked = new Uint8Array(map.width * map.height)
    for (const cell of drawing.water) {
        blocked[cell] = 1
    }
    coverLayers(blocked, map, navigation)
    for (const bounds of grid.plotPlacementObstacles ?? []) {
        cover(blocked, navigation, bounds)
    }
    for (const { position } of [...plants, ...(grid.landmarks ?? [])]) {
        blocked[cartographyCell(navigation, position)] = 1
    }
    for (const passage of grid.dungeonPassages ?? []) {
        cover(blocked, navigation, travelZoneBounds(passage))
        blocked[cartographyCell(navigation, passage.arrival)] = 1
    }
    return blocked
}

function coverLayers(
    blocked: Uint8Array,
    map: TiledMap,
    navigation: NavigationService
) {
    for (const layer of map.layers) {
        if (occupiedLayers.has(layer.name)) {
            layer.data?.forEach((gid, cell) => {
                if (gid !== 0) {
                    blocked[cell] = 1
                }
            })
        }
        if (
            [
                'Depth props',
                'Harvest sources',
                'Fortifications',
                'Dungeon passages',
            ].includes(layer.name)
        ) {
            for (const bounds of layer.objects ?? []) {
                cover(blocked, navigation, bounds)
            }
        }
        if (layer.name === 'Farm plots') {
            for (const center of layer.objects ?? []) {
                markBed(blocked, navigation, center)
            }
        }
    }
}

function markBed(
    mask: Uint8Array,
    navigation: NavigationService,
    position: Vector2
) {
    const { tileWidth, tileHeight } = navigation.grid
    const center = navigation.tileToWorld(navigation.worldToTile(position))
    cover(mask, navigation, {
        x: center.x - 1.5 * tileWidth,
        y: center.y - 1.5 * tileHeight,
        width: 3 * tileWidth,
        height: 3 * tileHeight,
    })
}

function reachableGround(
    navigation: NavigationService,
    roads: readonly number[]
) {
    const { width, height, solid, dungeonPassages } = navigation.grid
    const start = roads.find((cell) => {
        const x = cell % width
        const y = Math.floor(cell / width)
        return (
            solid[cell] === false &&
            (x === 0 || y === 0 || x === width - 1 || y === height - 1)
        )
    })
    const reached = new Uint8Array(width * height)
    if (start === undefined) {
        return reached
    }
    const passages = new Set(
        (dungeonPassages ?? []).flatMap((passage) =>
            navigation.cellsInBounds(travelZoneBounds(passage))
        )
    )
    const queue = [{ x: start % width, y: Math.floor(start / width) }]
    reached[start] = 1
    for (const tile of queue) {
        for (const neighbor of navigation.walkableNeighbors(tile)) {
            const cell = neighbor.y * width + neighbor.x
            if (reached[cell] === 0 && !passages.has(cell)) {
                reached[cell] = 1
                queue.push(neighbor)
            }
        }
    }
    return reached
}

const edgeInset = 3

// Keep route finding independent of placement: e.g. a bridge is a valid route.
export function surveyGround(
    navigation: NavigationService,
    roads: readonly number[],
    authored: Uint8Array
) {
    const { width, height, solid, buildings } = navigation.grid
    const blocked = authored.slice()
    for (const bounds of navigation.terrain.footprints()) {
        cover(blocked, navigation, bounds)
    }
    for (const { bounds } of buildings ?? []) {
        cover(blocked, navigation, bounds)
    }
    const reachable = reachableGround(navigation, roads)
    const available = new Set<number>()
    const quarters = Array.from({ length: 4 }, () => new Array<number>())
    const offsets = [-width, 0, width].flatMap((row) => [row - 1, row, row + 1])
    for (let y = edgeInset; y < height - edgeInset; y++) {
        for (let x = edgeInset; x < width - edgeInset; x++) {
            const cell = y * width + x
            if (
                reachable[cell] === 1 &&
                offsets.every(
                    (offset) =>
                        blocked[cell + offset] === 0 &&
                        solid[cell + offset] === false
                )
            ) {
                available.add(cell)
                const quarter =
                    Number(x >= width / 2) + 2 * Number(y >= height / 2)
                quarters[quarter]?.push(cell)
            }
        }
    }
    return { available, quarters }
}
