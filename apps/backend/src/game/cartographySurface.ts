import type {
    CartographySurfaceDrawing,
    Vector2,
    WorldLocationDefinition,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { EncounterMapObject } from './encounterData'
import type { NavigationService } from './navigation'
import type { TiledMap } from './navigationGrid'

export interface CartographySurface {
    drawing: CartographySurfaceDrawing
}

type SurfaceSymbol = CartographySurfaceDrawing['symbols'][number]
const steps: readonly Vector2[] = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
]

export function createCartographySurface(
    definition: WorldLocationDefinition,
    map: TiledMap,
    navigation: NavigationService
): CartographySurface {
    const { width, height } = map
    const terrain = layerData(map, 'Paths and ponds')
    const structures = layerData(map, 'Ruins')
    const waterRange = tilesetRange(map, '/water.json')
    const ruinRange = tilesetRange(map, '/walls.json')
    const townRange = tilesetRange(map, 'KenneyTinyTown/town.json')
    const paving = tilesetRange(map, '/paving.json')
    const road = new Set(navigation.grid.roads)
    // House floors share the outdoor paving tileset. Leave room for their
    // symbols on the sheet without changing the navigation grid or streets.
    const interiors = new Set(
        navigation.grid.buildings?.flatMap(({ bounds }) =>
            navigation.cellsInBounds(bounds)
        )
    )
    for (const [index, tile] of terrain.entries()) {
        if (inTileset(tile, paving) && !interiors.has(index)) {
            road.add(index)
        }
    }

    const props = layerObjects(map, 'Depth props')
    return {
        drawing: {
            width,
            height,
            road: [...road].sort((a, b) => a - b),
            water: terrain.flatMap((tile, index) =>
                inTileset(tile, waterRange) ? [index] : []
            ),
            trees: [
                ...new Set(
                    props
                        .filter(
                            (prop) =>
                                prop.type === 'depth_prop' &&
                                property(prop, 'treeProfile') !== undefined
                        )
                        .map((prop) =>
                            cartographyCell(navigation, {
                                x: prop.x + prop.width / 2,
                                y: Number(
                                    property(prop, 'baseY') ??
                                        prop.y + prop.height / 2
                                ),
                            })
                        )
                ),
            ],
            symbols: [
                ...surfaceLandmarks(definition, navigation, props),
                ...clusterSymbols(structures, width, ruinRange, 'ruins', 8),
                ...clusterSymbols(structures, width, townRange, 'building', 1),
            ],
        },
    }
}

function layerData(map: TiledMap, name: string): readonly number[] {
    return map.layers.find((layer) => layer.name === name)?.data ?? []
}

function layerObjects(
    map: TiledMap,
    name: string
): readonly EncounterMapObject[] {
    return map.layers.find((layer) => layer.name === name)?.objects ?? []
}

function property(object: EncounterMapObject, name: string): unknown {
    return object.properties?.find((entry) => entry.name === name)?.value
}

function tilesetRange(
    map: TiledMap,
    path: string
): [number, number] | undefined {
    const tilesets = map.tilesets ?? []
    const first = tilesets.find(
        ({ source }) => source?.endsWith(path) === true
    )?.firstgid
    if (first === undefined) {
        return undefined
    }
    const upper = Math.min(
        ...tilesets.map(({ firstgid }) =>
            firstgid > first ? firstgid : Infinity
        )
    )
    return [first, upper]
}

function inTileset(tile: number, range: [number, number] | undefined): boolean {
    return range !== undefined && tile >= range[0] && tile < range[1]
}

function surfaceLandmarks(
    definition: WorldLocationDefinition,
    navigation: NavigationService,
    props: readonly EncounterMapObject[]
): SurfaceSymbol[] {
    const { grid } = navigation
    const buildings = grid.buildings ?? []
    const town = grid.landmarks?.find(({ kind }) => kind === 'square')
    const mine = props.find(
        (prop) => property(prop, 'propId') === `${definition.id}:mine:facade`
    )
    return [
        ...(definition.biome === 'city'
            ? [
                  {
                      kind: 'town' as const,
                      ...(town === undefined
                          ? { x: grid.width / 2, y: grid.height / 2 }
                          : fractionalTile(navigation, town.position)),
                  },
              ]
            : []),
        ...buildings.map(({ bounds }) => ({
            kind: 'building' as const,
            ...fractionalTile(navigation, rectangleCenter(bounds)),
        })),
        ...(grid.dungeonPassages ?? []).map(({ position }) => ({
            kind: 'dungeon' as const,
            ...fractionalTile(navigation, position),
        })),
        ...(mine === undefined
            ? []
            : [
                  {
                      kind: 'mine' as const,
                      ...fractionalTile(navigation, rectangleCenter(mine)),
                  },
              ]),
    ]
}

function rectangleCenter({ x, y, width, height }: WorldObjectBounds): Vector2 {
    return { x: x + width / 2, y: y + height / 2 }
}

function fractionalTile(
    navigation: NavigationService,
    point: Vector2
): Vector2 {
    return {
        x: point.x / navigation.grid.tileWidth,
        y: point.y / navigation.grid.tileHeight,
    }
}

/** Cluster visual structures. A ruin's corners may be separated by entrances. */
function clusterSymbols(
    layer: readonly number[],
    width: number,
    range: [number, number] | undefined,
    kind: SurfaceSymbol['kind'],
    gap: number
): SurfaceSymbol[] {
    if (range === undefined) {
        return []
    }
    const unvisited = new Set(
        layer.flatMap((tile, index) => (inTileset(tile, range) ? [index] : []))
    )
    const symbols: SurfaceSymbol[] = []
    for (const start of unvisited) {
        unvisited.delete(start)
        const group = [start]
        let sumX = 0
        let sumY = 0
        for (const index of group) {
            const x = index % width
            const y = Math.floor(index / width)
            sumX += x + 0.5
            sumY += y + 0.5
            for (const step of steps) {
                for (let distance = 1; distance <= gap; distance++) {
                    const nx = x + step.x * distance
                    const ny = y + step.y * distance
                    const next = ny * width + nx
                    if (
                        nx >= 0 &&
                        nx < width &&
                        ny >= 0 &&
                        unvisited.delete(next)
                    ) {
                        group.push(next)
                    }
                }
            }
        }
        if (group.length > 3) {
            symbols.push({
                kind,
                x: sumX / group.length,
                y: sumY / group.length,
            })
        }
    }
    return symbols
}

export function cartographyCell(
    navigation: NavigationService,
    position: Vector2
): number {
    const { x, y } = navigation.worldToTile(position)
    return y * navigation.grid.width + x
}
