import type { CartographyMapSnapshot, Vector2 } from '@my-game-ratata/contracts'

import { kenneyCartographySymbols } from '@/shared/ui/external'

import type { AtlasPersonalMarker } from './cartographyView'

type Area = CartographyMapSnapshot['areas'][number]
type Floor = CartographyMapSnapshot['floors'][number]
type Stair = CartographyMapSnapshot['stairs'][number]
type Symbol = keyof typeof kenneyCartographySymbols
const symbols: Record<string, Symbol> = {
    city: 'castle',
    town: 'houses',
    building: 'house',
    village: 'houses',
    settlement: 'houses',
    mine: 'mine',
    ruin: 'ruins',
    ruins: 'ruins',
    dungeon: 'tower',
    tower: 'tower',
    forest: 'trees',
    water: 'lake',
    lookout: 'flag',
    gate: 'castle',
}

const imageCache = new Map<Symbol, HTMLImageElement>()
export function loadMapSymbols(onLoad: () => void): void {
    for (const [symbol, url] of Object.entries(kenneyCartographySymbols)) {
        const name = symbol as Symbol
        let image = imageCache.get(name)
        if (!image) {
            image = new Image()
            imageCache.set(name, image)
            image.src = url
        }
        if (!image.complete) image.addEventListener('load', onLoad, { once: true })
    }
}

export function mapSymbol(
    context: CanvasRenderingContext2D,
    name: Symbol,
    x: number,
    y: number,
    size: number
): void {
    const image = imageCache.get(name)
    if (!image?.complete || !image.naturalWidth) return
    const width = (size * image.naturalWidth) / Math.max(image.naturalWidth, image.naturalHeight)
    const height = (size * image.naturalHeight) / Math.max(image.naturalWidth, image.naturalHeight)
    context.drawImage(image, x - width / 2, y - height / 2, width, height)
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

export function drawSurface(
    context: CanvasRenderingContext2D,
    drawing: Area['drawing'],
    overview: boolean
) {
    const { width, water, trees, road } = drawing
    const scale = pixelsPerTile
    const color = (name: string) => mapColor(context.canvas, name)
    drawCells(context, trees, width, scale, color('forest'))
    drawCells(context, water, width, scale, color('water'))
    drawCells(context, road, width, scale, color('road'))
    if (overview) {
        const feature = drawing.symbols.find(({ kind }) => kind !== 'building')
        const marker = feature && symbols[feature.kind]
        const name = marker ?? (trees.length ? 'trees' : water.length ? 'lake' : undefined)
        if (name)
            mapSymbol(
                context,
                name,
                (width * scale) / 2,
                (drawing.height * scale) / 2,
                Math.min(width, drawing.height) * 2.6
            )
        return
    }
    for (const { kind, x, y } of drawing.symbols) {
        const name = symbols[kind] ?? 'house'
        const size = name === 'house' ? 23 : 31
        mapSymbol(context, name, x * scale, y * scale, size)
    }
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
