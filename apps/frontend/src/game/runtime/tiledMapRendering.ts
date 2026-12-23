import { DUNGEON_MASONRY_SOURCE } from '@my-game-ratata/contracts'

import { readMapBuildings } from './mapBuildings'
import { readDepthProps } from './mapDepthProps'
import type { TiledLandmark } from './mapLandmarks'
import { readWaterRocks } from './mapWaterRocks'
import { drawConnectedTerrain, terrainAtlasStart } from './terrainAutotile'
import { findTileset, type LoadedTileset, type TiledTilesetRef } from './tiledMapAssets'

interface MapTileLayer {
    data?: number[]
    name: string
    opacity?: number
    objects?: TiledLandmark[]
    type: string
    visible: boolean
}

export function renderMapDecorations(
    map: MapTiles & { tilesets: readonly TiledTilesetRef[] },
    tilesets: LoadedTileset[],
    bitmap: HTMLCanvasElement
) {
    const woodObjectsFirstGid = map.tilesets.find(
        ({ source }) => source === 'tilesets/MysticWoods/objects.json'
    )?.firstgid
    const depthObjects = map.layers.find(({ name }) => name === 'Depth props')?.objects ?? []
    const rocks = readWaterRocks(map, tilesets, depthObjects, bitmap)
    const buildings = map.layers.some(({ name }) => name === 'Building covers')
        ? readMapBuildings(
              map.layers.find(({ name }) => name === 'Buildings')?.objects ?? [],
              renderMap(map, tilesets, true)
          )
        : []
    return {
        woodObjectsFirstGid: woodObjectsFirstGid ?? 198,
        animatedWaterRocks: rocks?.animation,
        buildings,
        depthProps: readDepthProps(
            rocks ? depthObjects.filter((object) => !rocks.baked.has(object)) : depthObjects,
            (canvas, tiles, columns) => renderDepthProp(canvas, tiles, columns, map, tilesets),
            woodObjectsFirstGid
        ),
    }
}

interface MapTiles {
    width: number
    height: number
    tilewidth: number
    tileheight: number
    layers: readonly MapTileLayer[]
}

export function renderMap(
    map: MapTiles,
    tilesets: LoadedTileset[],
    onlyCovers = false
): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = map.width * map.tilewidth
    canvas.height = map.height * map.tileheight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D is not available')
    context.imageSmoothingEnabled = false
    for (const layer of map.layers) {
        if ((layer.name === 'Building covers') !== onlyCovers || !isVisibleTileLayer(layer))
            continue
        const area =
            layer.name === 'Paths and ponds' ? terrainForTile(map, layer.data, tilesets) : undefined
        context.globalAlpha = layer.opacity ?? 1
        layer.data.forEach((gid, index) =>
            drawTile(context, map, gid, index, tilesets, area?.(gid))
        )
    }
    if (!onlyCovers) paintMasonryCaps(context, map, tilesets)
    context.globalAlpha = 1
    return canvas
}

// A bridge continues the road at each bank while the river still flows beneath it.
function terrainForTile(map: MapTiles, ground: number[], tilesets: readonly LoadedTileset[]) {
    const deck = map.layers.find(
        (layer) => layer.name === 'Bridges' && isVisibleTileLayer(layer) && (layer.opacity ?? 1) > 0
    )?.data
    const path = tilesets.find(({ tileset }) => tileset.name === 'plains')?.firstgid
    if (!deck || path === undefined) return () => ground
    const connected = ground.map((gid, index) => (deck[index] ? path : gid))
    return (gid: number) => (terrainAtlasStart(gid) === path ? connected : ground)
}

/** Clear the baked wall pixels and draw all visible layers again at the affected coordinates. */
export function redrawDungeonTiles(
    canvas: HTMLCanvasElement,
    map: MapTiles,
    tilesets: LoadedTileset[],
    indices: ReadonlySet<number>
): void {
    const context = canvas.getContext('2d')
    if (!context) return
    const hasOverhang = tilesets.some((atlas) => masonryOverhang(map, atlas) > 0)
    if (!hasOverhang) {
        clearDungeonTiles(context, map, indices)
        paintDungeonTiles(context, map, tilesets, indices)
        return
    }

    // A changed facade can remove pixels over the cell above. A wall below
    // that area can also paint into it, so replay both rows under a dirty clip.
    const dirty = new Set(indices)
    for (const index of indices) {
        if (index >= map.width) dirty.add(index - map.width)
    }
    const repaint = new Set(dirty)
    const clip = new Path2D()
    for (const index of dirty) {
        const { x, y } = tilePosition(map, index)
        clip.rect(x, y, map.tilewidth, map.tileheight)
        if (index + map.width < map.width * map.height) repaint.add(index + map.width)
    }
    context.save()
    context.clip(clip)
    context.clearRect(0, 0, canvas.width, canvas.height)
    const sorted = [...repaint].sort((a, b) => a - b)
    paintDungeonTiles(context, map, tilesets, sorted)
    paintMasonryCaps(context, map, tilesets, sorted)
    context.restore()
}

function clearDungeonTiles(
    context: CanvasRenderingContext2D,
    map: MapTiles,
    indices: Iterable<number>
): void {
    for (const index of indices) {
        const { x, y } = tilePosition(map, index)
        context.clearRect(x, y, map.tilewidth, map.tileheight)
    }
}

function paintDungeonTiles(
    context: CanvasRenderingContext2D,
    map: MapTiles,
    tilesets: LoadedTileset[],
    indices: Iterable<number>
): void {
    for (const layer of map.layers) {
        if (layer.name === 'Building covers' || !isVisibleTileLayer(layer)) continue
        context.globalAlpha = layer.opacity ?? 1
        for (const index of indices) drawTile(context, map, layer.data[index] ?? 0, index, tilesets)
    }
    context.globalAlpha = 1
}

function masonryOverhang(map: MapTiles, atlas: LoadedTileset): number {
    return atlas.source === DUNGEON_MASONRY_SOURCE
        ? Math.max(0, atlas.tileset.tileheight - map.tileheight)
        : 0
}

function paintMasonryCaps(
    context: CanvasRenderingContext2D,
    map: MapTiles,
    tilesets: readonly LoadedTileset[],
    indices?: Iterable<number>
): void {
    const atlas = tilesets.find((tileset) => masonryOverhang(map, tileset) > 0)
    const walls = map.layers.find(({ name }) => name === 'Dungeon walls')
    if (!atlas || !walls || !isVisibleTileLayer(walls)) return

    // The projected cap is in front of the adjacent floor, including stair treads.
    const height = masonryOverhang(map, atlas)
    const limit = atlas.firstgid + (atlas.tileset.tilecount ?? Infinity)
    context.globalAlpha = walls.opacity ?? 1
    for (const index of indices ?? walls.data.keys()) {
        const gid = walls.data[index] ?? 0
        if (gid < atlas.firstgid || gid >= limit) continue
        drawTileGraphic(context, map, gid, index, atlas, {
            sourceTop: 0,
            sourceHeight: height,
            targetOffset: -height,
            targetHeight: height,
        })
    }
    context.globalAlpha = 1
}

function isVisibleTileLayer(layer: MapTileLayer): layer is MapTileLayer & { data: number[] } {
    return layer.type === 'tilelayer' && layer.data !== undefined && layer.visible
}

function tilePosition(map: MapTiles, index: number) {
    return {
        x: (index % map.width) * map.tilewidth,
        y: Math.floor(index / map.width) * map.tileheight,
    }
}

function drawTile(
    context: CanvasRenderingContext2D,
    map: MapTiles,
    gid: number,
    index: number,
    tilesets: LoadedTileset[],
    terrain?: number[]
): void {
    const loaded = gid === 0 ? undefined : findTileset(gid, tilesets)
    if (!loaded) return
    if (
        terrain &&
        drawConnectedTerrain(
            context,
            loaded.image,
            terrain,
            map.width,
            map.height,
            index,
            map.tilewidth,
            map.tileheight
        )
    )
        return

    const overhang = masonryOverhang(map, loaded)
    drawTileGraphic(context, map, gid, index, loaded, {
        sourceTop: overhang,
        sourceHeight: loaded.tileset.tileheight - overhang,
        targetOffset: 0,
        targetHeight: map.tileheight,
    })
}

function drawTileGraphic(
    context: CanvasRenderingContext2D,
    map: MapTiles,
    gid: number,
    index: number,
    { firstgid, image, tileset }: LoadedTileset,
    {
        sourceTop,
        sourceHeight,
        targetOffset,
        targetHeight,
    }: {
        sourceTop: number
        sourceHeight: number
        targetOffset: number
        targetHeight: number
    }
): void {
    const tileId = gid - firstgid
    const sourceX = (tileId % tileset.columns) * tileset.tilewidth
    const sourceY = Math.floor(tileId / tileset.columns) * tileset.tileheight
    const { x, y } = tilePosition(map, index)
    context.drawImage(
        image,
        sourceX,
        sourceY + sourceTop,
        tileset.tilewidth,
        sourceHeight,
        x,
        y + targetOffset,
        map.tilewidth,
        targetHeight
    )
}

export function renderDepthProp(
    canvas: HTMLCanvasElement,
    tiles: number[],
    columns: number,
    map: MapTiles,
    tilesets: LoadedTileset[]
): void {
    const context = canvas.getContext('2d')
    if (!context) return
    context.imageSmoothingEnabled = false
    const propMap = { ...map, width: columns }
    tiles.forEach((gid, index) => drawTile(context, propMap, gid, index, tilesets))
}
