import type { CartographyMapSnapshot, Vector2 } from '@my-game-ratata/contracts'

import { kenneyCartographySymbols } from '@/shared/ui/external'

import { terrainPaths } from './cartographyContours'
import {
    type MapSymbol,
    overviewRoads,
    type SurfaceMode,
    surfaceStamps,
} from './cartographySymbols'
import type { AtlasPersonalMarker } from './cartographyView'

type Area = CartographyMapSnapshot['areas'][number]
type Floor = CartographyMapSnapshot['floors'][number]
type Stair = CartographyMapSnapshot['stairs'][number]
const imageCache = new Map<MapSymbol, HTMLImageElement>()
let ready: Promise<unknown> | undefined
export function loadMapSymbols(onLoad: () => void): void {
    ready ??= Promise.allSettled(
        Object.entries(kenneyCartographySymbols).map(([name, { src }]) => {
            const image = new Image()
            imageCache.set(name as MapSymbol, image)
            image.src = src
            return image.decode()
        })
    )
    void ready.then(onLoad)
}

export function mapSymbol(
    context: CanvasRenderingContext2D,
    name: MapSymbol,
    x: number,
    y: number,
    size: number
): void {
    const image = imageCache.get(name)
    if (!image?.complete || !image.naturalWidth) return
    const { left, top, width, height } = kenneyCartographySymbols[name]
    const scale = size / Math.max(width, height)
    context.drawImage(
        image,
        left,
        top,
        width,
        height,
        x - (width * scale) / 2,
        y - (height * scale) / 2,
        width * scale,
        height * scale
    )
}

export function mapColor(canvas: HTMLCanvasElement, name: string) {
    return getComputedStyle(canvas).getPropertyValue(`--ui-cartography-${name}`).trim()
}

function drawCells(
    context: CanvasRenderingContext2D,
    cells: readonly number[],
    gridWidth: number,
    scale: number,
    color: string
) {
    context.fillStyle = color
    context.beginPath()
    for (const cell of cells)
        context.rect((cell % gridWidth) * scale, Math.floor(cell / gridWidth) * scale, scale, scale)
    context.fill()
}

export const pixelsPerTile = 6

// Each rectangular overlap is one crossing. Count from its north-west tile
// so the drawing stays independent of the order of cells in a snapshot.
export function bridgeFootprints({ width, road, water }: Area['drawing']) {
    const wet = new Set(water)
    const bridges = new Set(road.filter((cell) => wet.has(cell)))
    const spans = []
    for (const cell of bridges) {
        const x = cell % width
        if (bridges.has(cell - width) || (x > 0 && bridges.has(cell - 1))) continue
        let w = 1
        let h = 1
        while (x + w < width && bridges.has(cell + w)) w++
        while (bridges.has(cell + h * width)) h++
        spans.push({ x, y: Math.floor(cell / width), width: w, height: h })
    }
    return spans
}

function drawBridges(
    context: CanvasRenderingContext2D,
    drawing: Area['drawing'],
    compact: boolean
) {
    if (!drawing.water.length || !drawing.road.length) return
    const bridges = bridgeFootprints(drawing)
    if (!bridges.length) return
    const timber = mapColor(context.canvas, 'timber')
    const ink = mapColor(context.canvas, 'ink')
    const seam = mapColor(context.canvas, 'faint-ink')
    const scale = pixelsPerTile
    for (const { x, y, width, height } of bridges) {
        context.save()
        context.translate((x + width / 2) * scale, (y + height / 2) * scale)
        if (height > width) context.rotate(Math.PI / 2)
        const deck = Math.min(width, height) * scale
        const length = Math.max(width, height) * scale + 2 * Math.round(deck / 4)
        const rail = Math.max(1, Math.round(deck / (compact ? 4 : 9)))
        const planks = Math.max(3, Math.round(length / (compact ? 10 : 5)))
        context.fillStyle = timber
        context.fillRect(-length / 2, -deck / 2, length, deck)
        context.fillStyle = seam
        for (let i = 1; i < planks; i++) {
            const join = Math.round((i * length) / planks) - length / 2
            context.fillRect(join, -deck / 2, Math.max(1, Math.round(rail / 2)), deck)
        }
        context.fillStyle = ink
        for (const side of [-1, 1]) {
            const edge = (side * (deck + rail)) / 2
            context.fillRect(-length / 2, edge - rail / 2, length, rail)
            for (const end of [-1, 1]) {
                context.fillRect((end * length) / 2 - rail, edge - rail, 2 * rail, 2 * rail)
            }
        }
        context.restore()
    }
}

// A subpixel stroke can disappear when the browser scales a small overview.
function penWidth(context: CanvasRenderingContext2D, tiles: number) {
    return Math.max(tiles, 1.3 / context.getTransform().a)
}

function drawWater(context: CanvasRenderingContext2D, drawing: Area['drawing'], compact: boolean) {
    const { width, height, water, road } = drawing
    if (!water.length) return
    const { wash, outline } = terrainPaths(drawing, water)
    context.fillStyle = mapColor(context.canvas, 'water')
    context.fill(wash)
    context.strokeStyle = mapColor(context.canvas, 'ink')
    context.lineWidth = penWidth(context, Math.min(width, height) * (compact ? 0.008 : 0.004))
    context.stroke(outline)

    const spacing = Math.max(2, Math.round(height * (compact ? 0.095 : 0.065)))
    const candidates = rippleCenters(water, road, width, spacing)
    const occupied = new Set<number>()
    context.lineWidth *= 0.7
    context.beginPath()
    for (const { cell, depth } of candidates.sort((a, b) => b.depth - a.depth)) {
        if (occupied.has(cell)) continue
        const col = cell % width
        const x = col + 0.5
        const y = Math.floor(cell / width) + 0.75
        const r = Math.min(spacing * 0.3, depth * 0.72)
        context.moveTo(x - r, y)
        context.quadraticCurveTo(x - r * 0.45, y, x, y - r * 0.52)
        context.quadraticCurveTo(x + r * 0.45, y, x + r, y)
        for (let dy = -spacing; dy <= spacing; dy++)
            for (let dx = -spacing; dx <= spacing; dx++)
                if (dx * dx + dy * dy < spacing * spacing && col + dx >= 0 && col + dx < width)
                    occupied.add(cell + dy * width + dx)
    }
    context.stroke()
}

function rippleCenters(water: number[], road: number[], width: number, spacing: number) {
    const wet = new Set(water)
    for (const cell of road) wet.delete(cell)
    // Repeat short crests inside both narrow streams and isolated pools.
    const half = Math.max(1, Math.floor(spacing / 4))
    const candidates = []
    for (const cell of wet) {
        const col = cell % width
        // Start in deep water so the ripples stay away from the shoreline.
        let depth = 0
        for (let i = 1; i <= spacing; i++) {
            if (
                col < i ||
                col + i >= width ||
                !wet.has(cell - i) ||
                !wet.has(cell + i) ||
                !wet.has(cell - i * width) ||
                !wet.has(cell + i * width)
            )
                break
            depth = i
        }
        if (depth >= half) candidates.push({ cell, depth })
    }

    return candidates
}

function drawPaving(
    context: CanvasRenderingContext2D,
    { road, width, height }: Area['drawing'],
    wash: Path2D
) {
    const span = Math.min(width, height)
    // Use the pack's masonry hatch for the broad paved squares.
    const paving = new Set(road)
    const radius = Math.max(1, Math.round(span * 0.04))
    const step = radius * 3
    context.save()
    context.clip(wash)
    for (let y = radius; y < height - radius; y += step) {
        for (let x = radius; x < width - radius; x += step) {
            const cell = y * width + x
            if (
                [0, -radius, radius, -radius * width, radius * width].every((d) =>
                    paving.has(cell + d)
                )
            )
                mapSymbol(context, 'bricks', x, y, step * 0.86)
        }
    }
    context.restore()
}

export function drawSurface(
    context: CanvasRenderingContext2D,
    drawing: Area['drawing'],
    mode: SurfaceMode,
    compass = mode === 'detail'
) {
    if (mode === 'overview') drawing = { ...drawing, road: overviewRoads(drawing) }
    const { width, height, road } = drawing
    const compact = mode !== 'detail'
    const span = Math.min(width, height)
    context.save()
    context.scale(pixelsPerTile, pixelsPerTile)
    context.lineJoin = 'round'
    context.lineCap = 'round'
    context.imageSmoothingQuality = 'high'
    drawWater(context, drawing, compact)
    if (road.length) {
        const { outline, wash } = terrainPaths(drawing, road)
        context.fillStyle = mapColor(context.canvas, 'road')
        context.fill(wash)
        context.strokeStyle = mapColor(context.canvas, 'ink')
        context.lineWidth = penWidth(context, span * (compact ? 0.0085 : 0.0035))
        context.stroke(outline)
        const town = drawing.symbols.find((s) => s.kind === 'town')
        if (town && mode !== 'overview') {
            drawPaving(context, drawing, wash)
        }
    }
    for (const { x, y, name, size } of surfaceStamps(drawing, mode, compass)) {
        if (name === 'mine') {
            mapSymbol(context, 'rocks', x - size * 0.12, y - size * 0.3, size * 0.4)
            mapSymbol(context, name, x, y + size * 0.19, size * 0.9)
        } else if (name === 'spire') {
            mapSymbol(context, 'spire', x + size * 0.17, y - size * 0.05, size * 0.89)
            mapSymbol(context, 'pine', x - size * 0.18, y + size * 0.14, size * 0.72)
        } else mapSymbol(context, name, x, y, size)
    }
    context.restore()
    drawBridges(context, drawing, compact)
}

export function drawFloor(
    context: CanvasRenderingContext2D,
    floor: Floor,
    stairs: readonly Stair[]
) {
    const scale = pixelsPerTile
    const color = (name: string) => mapColor(context.canvas, name)
    drawCells(context, floor.corridors, floor.width, scale, color('room'))
    for (const { bounds, secret } of floor.rooms) {
        const { x, y, width, height } = bounds
        context.fillStyle = color(secret ? 'secret' : 'room')
        context.strokeStyle = color('ink')
        context.fillRect(x * scale, y * scale, width * scale, height * scale)
        context.strokeRect(x * scale, y * scale, width * scale, height * scale)
    }
    for (const position of stairsOnFloor(stairs, floor.id)) {
        mapSymbol(context, 'diamond', position.x * scale, position.y * scale, 22)
    }
}

function stairsOnFloor(stairs: readonly Stair[], floorId: string): Vector2[] {
    return stairs.flatMap(({ from, to }) =>
        [from, to]
            .filter(({ locationId }) => locationId === floorId)
            .map(({ position }) => position)
    )
}

export function drawMapPosition(context: CanvasRenderingContext2D, point: Vector2, radius: number) {
    context.beginPath()
    context.arc(point.x, point.y, radius, 0, Math.PI * 2)
    context.fillStyle = mapColor(context.canvas, 'pose')
    context.strokeStyle = mapColor(context.canvas, 'pose-edge')
    context.lineWidth = Math.max(1, radius / 3)
    context.fill()
    context.stroke()
}

export function drawPersonalMarkers(
    context: CanvasRenderingContext2D,
    markers: readonly AtlasPersonalMarker[]
): void {
    const ink = mapColor(context.canvas, 'marker')
    const paper = mapColor(context.canvas, 'pose-edge')
    for (const { number, position } of markers) {
        const x = position.x * pixelsPerTile
        const y = position.y * pixelsPerTile
        context.beginPath()
        context.moveTo(x, y)
        context.lineTo(x - 5, y - 10)
        context.lineTo(x + 5, y - 10)
        context.fillStyle = ink
        context.fill()
        context.beginPath()
        context.arc(x, y - 13, 9, 0, Math.PI * 2)
        context.fill()
        context.fillStyle = paper
        context.font = 'bold 9px system-ui, sans-serif'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(String(number), x, y - 13)
    }
}
