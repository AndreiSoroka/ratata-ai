import {
    CENTER_LOCATION_ID,
    type DungeonRevealSnapshot,
    readTrainingMapData,
    type TrainingMapData,
} from '@my-game-ratata/contracts'

import { type AmbientTerrain, readAmbientTerrain } from './mapAmbientTerrain'
import type { MapBuilding } from './mapBuildings'
import type { MapDepthProp } from './mapDepthProps'
import type { DungeonDoorArt, DungeonMasonryColumns } from './mapDungeonArt'
import type { DungeonFixtures } from './mapDungeonFixtures'
import type { DungeonLight } from './mapDungeonLights'
import { readTiledTerrain } from './mapDungeonTerrain'
import type { TiledLandmark } from './mapLandmarks'
import type { FootstepMap } from './mapSurfaces'
import type { MapVisibility } from './mapVisibility'
import { type AnimatedWater, readWaterAnimation } from './mapWaterAnimation'
import type { AnimatedWaterRocks } from './mapWaterRocks'
import { fetchJson, type LoadedTileset, loadTileset, type TiledTilesetRef } from './tiledMapAssets'
import { renderDepthProp, renderMap, renderMapDecorations } from './tiledMapRendering'

interface TiledLayer {
    data?: number[]
    height: number
    name: string
    opacity?: number
    properties?: { name: string; value: unknown }[]
    objects?: TiledLandmark[]
    type: string
    visible: boolean
    width: number
}

export interface TiledMap {
    height: number
    layers: TiledLayer[]
    properties?: { name: string; value: unknown }[]
    tileheight: number
    tilesets: TiledTilesetRef[]
    tilewidth: number
    width: number
}

export interface RenderedTiledMap {
    plotTilesets?: readonly LoadedTileset[]
    ambientTerrain?: AmbientTerrain
    animatedWater?: AnimatedWater
    animatedWaterRocks?: AnimatedWaterRocks
    training: TrainingMapData
    bitmap: HTMLCanvasElement
    buildings: MapBuilding[]
    depthProps: MapDepthProp[]
    dungeonLights?: DungeonLight[]
    dungeonFixtures?: DungeonFixtures
    facadeDoorIds: ReadonlySet<string>
    dungeonDoorArt?: DungeonDoorArt
    dungeonMasonryColumns?: DungeonMasonryColumns
    applyDungeonReveals?: (reveals: readonly DungeonRevealSnapshot[]) => boolean
    harvestGraphics: HarvestGraphics
    footsteps: FootstepMap
    visibility: MapVisibility
    height: number
    tileHeight: number
    tileWidth: number
    width: number
    worldHeight: number
    worldWidth: number
}

export interface HarvestGraphics {
    branches?: HTMLCanvasElement
    forest: HTMLCanvasElement
    apple?: HTMLCanvasElement
    pine?: HTMLCanvasElement
    stumps: { thick: HTMLCanvasElement; thin: HTMLCanvasElement }
    logs: Record<'long' | 'short', { plain: HTMLCanvasElement; mossy: HTMLCanvasElement }>
    sapling: HTMLCanvasElement
    grave: HTMLCanvasElement
}

export async function loadRenderedTiledMap(
    baseUrl = '/game/map',
    mapName = `${CENTER_LOCATION_ID}.json`,
    assetUrl?: string
): Promise<RenderedTiledMap> {
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
    const mapUrl = new URL(assetUrl ?? `${normalizedBase}${mapName}`, window.location.origin)
    const map = await fetchJson<TiledMap>(mapUrl)
    const tilesets = await Promise.all(
        map.tilesets.map((tileset) => loadTileset(normalizedBase, tileset))
    )
    const bitmap = renderMap(map, tilesets)
    const waterTileset = tilesets.find(({ tileset }) => tileset.name === 'water')
    const { woodObjectsFirstGid, ...decorations } = renderMapDecorations(map, tilesets, bitmap)
    const terrain = readTiledTerrain(map, bitmap, tilesets, decorations.depthProps, mapName)

    return {
        animatedWater: readWaterAnimation(map, tilesets, waterTileset),
        ambientTerrain: readAmbientTerrain(
            map,
            waterTileset && {
                firstgid: waterTileset.firstgid,
                tilecount: waterTileset.tileset.tilecount,
            }
        ),
        training: readTrainingMapData(
            map,
            mapName === 'map1.json' ? CENTER_LOCATION_ID : mapName.replace(/\.json$/, '')
        ),
        bitmap,
        plotTilesets: tilesets,
        ...decorations,
        harvestGraphics: readHarvestGraphics(map, tilesets, woodObjectsFirstGid),
        ...terrain,
        height: map.height,
        tileHeight: map.tileheight,
        tileWidth: map.tilewidth,
        width: map.width,
        worldHeight: map.height * map.tileheight,
        worldWidth: map.width * map.tilewidth,
    }
}

function readHarvestGraphics(
    map: TiledMap,
    tilesets: LoadedTileset[],
    objects: number
): HarvestGraphics {
    const bitmap = (x: number, y: number, columns: number, rows: number) => {
        const canvas = document.createElement('canvas')
        canvas.width = columns * 16
        canvas.height = rows * 16
        const tiles = Array.from(
            { length: columns * rows },
            (_, index) => objects + (y + Math.floor(index / columns)) * 16 + x + (index % columns)
        )
        renderDepthProp(canvas, tiles, columns, map, tilesets)
        return canvas
    }
    const longLog = bitmap(6, 9, 3, 1)
    const mossyShortLog = bitmap(6, 5, 2, 1)
    return {
        branches: branchesBitmap(),
        forest: bitmap(0, 5, 3, 4),
        apple: bitmap(3, 5, 3, 4),
        pine: pineBitmap(map, tilesets),
        stumps: { thin: bitmap(10, 5, 2, 2), thick: bitmap(10, 7, 2, 2) },
        logs: {
            long: { plain: longLog, mossy: mossyLongLog(longLog, mossyShortLog) },
            short: { plain: bitmap(6, 6, 2, 1), mossy: mossyShortLog },
        },
        sapling: bitmap(6, 7, 2, 2),
        grave: bitmap(6, 0, 1, 1),
    }
}

function mossyLongLog(long: HTMLCanvasElement, mossy: HTMLCanvasElement): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = long.width
    canvas.height = long.height
    const context = canvas.getContext('2d')
    const source = mossy.getContext('2d')
    if (!context || !source) return long
    context.drawImage(long, 0, 0)
    const log = context.getImageData(0, 0, long.width, long.height)
    const foliage = source.getImageData(0, 0, mossy.width, mossy.height)
    for (let y = 0; y < mossy.height; y++) {
        for (let x = 0; x < mossy.width; x++) {
            const start = (y * mossy.width + x) * 4
            const [red, green, blue, alpha] = foliage.data.subarray(start, start + 4)
            // Transfer the opaque greens and pinks without the short log's wood or shadow.
            if (alpha === 255 && (green! > red! || blue! > green!)) {
                log.data.set(foliage.data.subarray(start, start + 4), (y * long.width + x) * 4)
            }
        }
    }
    context.putImageData(log, 0, 0)
    return canvas
}

function branchesBitmap(): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 16
    const context = canvas.getContext('2d')
    if (context) {
        context.strokeStyle = '#503b28'
        context.lineWidth = 3
        context.beginPath()
        context.moveTo(2, 12)
        context.lineTo(13, 5)
        context.moveTo(3, 5)
        context.lineTo(12, 12)
        context.stroke()
        context.strokeStyle = '#b08b52'
        context.lineWidth = 1
        context.stroke()
    }
    return canvas
}

function pineBitmap(map: TiledMap, tilesets: LoadedTileset[]): HTMLCanvasElement {
    const town =
        map.tilesets.find((tileset) => tileset.source.includes('TinyTown'))?.firstgid ?? 512
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 32
    renderDepthProp(canvas, [town + 4, town + 16], 1, map, tilesets)
    return canvas
}
