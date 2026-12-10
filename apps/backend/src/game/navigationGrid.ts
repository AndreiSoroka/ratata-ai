import {
    CENTER_LOCATION_ID,
    MARKET_CART_ANCHOR,
    readTrainingMapData,
} from '@my-game-ratata/contracts'

import { isDungeonMap, readDungeonMapData } from './dungeonMapData'
import { type EncounterMapObject, readEncounterData } from './encounterData'
import { readMapBuildings } from './mapBuildings'
import {
    type CityMapMetadata,
    readCityAnchors,
    readCityAreas,
} from './mapCityAnchors'
import { readMapLandmarks } from './mapLandmarks'
import type { MapGrid } from './navigation'
import { readRoadCells } from './navigationRoads'
import { readNavigationSurfaces } from './navigationSurfaces'
import {
    readWorldContainers,
    readWorldDoors,
    readWorldObjects,
} from './worldObjectData'

interface TiledProperty {
    name: string
    type: string
    value: unknown
}

interface TiledLayer {
    objects?: EncounterMapObject[]
    data?: number[]
    height: number
    name: string
    properties?: TiledProperty[]
    type: string
    width: number
}

export interface TiledMap {
    height: number
    layers: TiledLayer[]
    properties?: TiledProperty[]
    tileheight: number
    tilewidth: number
    tilesets?: Array<{ firstgid: number; source?: string }>
    width: number
}

export function readTiledMap(value: unknown): TiledMap {
    if (typeof value !== 'object' || value === null) {
        throw new Error('Invalid world map')
    }
    const map = value as TiledMap
    if (
        ![map.width, map.height, map.tilewidth, map.tileheight].every(
            (number) => Number.isSafeInteger(number) && number > 0
        ) ||
        !Array.isArray(map.layers)
    ) {
        throw new Error('Invalid world map dimensions or layers')
    }
    for (const layer of map.layers) {
        if (
            layer.type === 'tilelayer' &&
            (!Array.isArray(layer.data) ||
                layer.data.length !== map.width * map.height)
        ) {
            throw new Error('Invalid world tile layer')
        }
    }
    return map
}

export function buildGrid(mapId: string, map: TiledMap): MapGrid {
    const solid = new Array<boolean>(map.width * map.height).fill(false)
    const solidLayerNames: string[] = []

    for (const layer of map.layers) {
        if (layer.type !== 'tilelayer' || layer.data === undefined) {
            continue
        }

        if (!isSolidLayer(layer)) {
            continue
        }

        solidLayerNames.push(layer.name)
        markSolidTiles(solid, layer.data)
    }

    const resourceCells =
        map.layers.find((layer) => layer.name === 'Resource collision')?.data ??
        []
    const planting = map.layers.find(
        (layer) => layer.name === 'Plantable ground'
    )?.data
    const encounters = readEncounterData(map, mapId)
    const buildings = readMapBuildings(map)
    const { fixed, obstacles } = readPlacementObstacles(map, mapId)
    return {
        ...cityMetadata(map, obstacles),
        plotPlacementObstacles: [
            ...fixed,
            ...buildings.map(({ bounds }) => bounds),
        ],
        ...readDungeonMapData(map, mapId),
        ...readDungeonSprings(map, mapId),
        buildings,
        landmarks: readMapLandmarks(
            map,
            mapId === 'map1' ? CENTER_LOCATION_ID : mapId
        ),
        containers: readWorldContainers(map, mapId),
        doors: readWorldDoors(
            map,
            mapId === 'map1' ? CENTER_LOCATION_ID : mapId
        ),
        training: readTrainingMapData(
            map,
            mapId === 'map1' ? CENTER_LOCATION_ID : mapId
        ),
        ...(encounters === undefined ? {} : { encounters }),
        ...readSpeechTransparency(map),
        roads: authoredRoads(map),
        baseSolid: solid.map(
            (blocked, index) => blocked && (resourceCells[index] ?? 0) === 0
        ),
        plantable: solid.map((_, index) => planting?.[index] === 1),
        surfaces: readNavigationSurfaces(map),
        height: map.height,
        id: mapId,
        solid,
        solidLayerNames,
        tileHeight: map.tileheight,
        tileWidth: map.tilewidth,
        width: map.width,
    }
}

function readDungeonSprings(
    map: TiledMap,
    mapId: string
): Pick<MapGrid, 'dungeonSprings'> {
    if (!isDungeonMap(map)) {
        return {}
    }
    const sources = readWorldObjects(map, mapId)
        .filter(({ waterSource }) => waterSource === 'spring')
        .map(({ id, bounds }) => ({ id, bounds }))
    return sources.length === 0 ? {} : { dungeonSprings: sources }
}

function propId(object: EncounterMapObject) {
    return object.properties?.find(({ name }) => name === 'propId')?.value
}

function readPlacementObstacles(map: TiledMap, mapId: string) {
    // Ponds provide exact wet cells so the cart may still park on dry ground.
    const interactions = readWorldObjects(map, mapId).flatMap(
        ({ bounds, interactionAreas }) => interactionAreas ?? [bounds]
    )
    const props = map.layers.find(
        ({ name, type }) => name === 'Depth props' && type === 'objectgroup'
    )?.objects
    const harvestables =
        map.layers.find((layer) => layer.name === 'Harvest sources')?.objects ??
        []
    const removable = new Set(
        harvestables.map(propId).filter((id) => typeof id === 'string')
    )
    const all = (props ?? []).filter(({ type }) => type === 'depth_prop')
    const fixed = all.filter((prop) => {
        const id = propId(prop)
        return typeof id !== 'string' || !removable.has(id)
    })
    const area = ({ x, y, width, height }: EncounterMapObject) => ({
        x,
        y,
        width,
        height,
    })
    return {
        obstacles: [...interactions, ...all.map(area)],
        fixed: [...interactions, ...fixed.map(area)],
    }
}

function authoredRoads(map: TiledMap): ReadonlySet<number> {
    return readRoadCells(
        map.properties?.find(({ name }) => name === 'roadCells')?.value,
        map.width * map.height
    )
}

function readSpeechTransparency(
    map: TiledMap
): Pick<MapGrid, 'speechTransparent'> {
    const cells = new Set<number>()
    const props = map.layers.find(
        (layer) => layer.type === 'objectgroup' && layer.name === 'Depth props'
    )?.objects
    const independentSolids = map.layers.filter(
        (layer) =>
            layer.type === 'tilelayer' &&
            layer.name !== 'Collision' &&
            isSolidLayer(layer)
    )
    for (const prop of props ?? []) {
        if (
            prop.type !== 'depth_prop' ||
            prop.properties?.some(
                ({ name, value }) =>
                    name === 'speechTransparent' && value === true
            ) !== true
        ) {
            continue
        }
        const { left, top, right, bottom } = speechFootprint(prop, map)
        for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
                const index = y * map.width + x
                if (
                    independentSolids.every(
                        (layer) => (layer.data?.[index] ?? 0) === 0
                    )
                ) {
                    cells.add(index)
                }
            }
        }
    }
    return cells.size === 0 ? {} : { speechTransparent: cells }
}

function speechFootprint(prop: EncounterMapObject, map: TiledMap) {
    const left = prop.x / map.tilewidth
    const top = prop.y / map.tileheight
    const right = (prop.x + prop.width) / map.tilewidth
    const bottom = (prop.y + prop.height) / map.tileheight
    if (
        ![left, top, right, bottom].every(Number.isInteger) ||
        left < 0 ||
        top < 0 ||
        right > map.width ||
        bottom > map.height ||
        right <= left ||
        bottom <= top
    ) {
        throw new Error('Invalid speech-transparent furniture footprint')
    }
    return { left, top, right, bottom }
}

function cityMetadata(
    map: TiledMap,
    obstacles: ReturnType<typeof readPlacementObstacles>['obstacles']
): CityMapMetadata {
    const cityAnchors = readCityAnchors(map)
    const cityAreas = readCityAreas(map)
    return {
        ...(cityAnchors === undefined ? {} : { cityAnchors }),
        ...(cityAreas === undefined ? {} : { cityAreas }),
        ...(cityAnchors?.[MARKET_CART_ANCHOR] === undefined
            ? {}
            : {
                  cartPlacementObstacles: obstacles,
              }),
    }
}

function isSolidLayer(layer: TiledLayer): boolean {
    const solidProperty = layer.properties?.find(
        (property) => property.name === 'solid'
    )

    return layer.name === 'Fence' || solidProperty?.value === true
}

function markSolidTiles(solid: boolean[], tileIds: number[]): void {
    for (let index = 0; index < tileIds.length; index += 1) {
        if (tileIds[index] !== 0) {
            solid[index] = true
        }
    }
}
