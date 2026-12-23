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
    const seam = mapColor(context.canvas, 'road')
    const scale = pixelsPerTile
    for (const { x, y, width, height } of bridges) {
        context.save()
        context.translate((x + width / 2) * scale, (y + height / 2) * scale)
        if (height > width) context.rotate(Math.PI / 2)
        const deck = Math.min(width, height) * scale
        const length = Math.max(width, height) * scale + 2 * Math.round(deck / 4)
        const rail = Math.max(1, Math.round(deck / (compact ? 3 : 9)))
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

function landmarkMarker(drawing: Area['drawing'], landmark: Vector2, size: number) {
    const { width, height, road, water } = drawing
    const blocked = new Set([...road, ...water])
    const reach = size / 2
    function atLandmark(radius: number) {
        return {
            x: Math.max(radius, Math.min(landmark.x, width - radius)),
            y: Math.max(radius, Math.min(landmark.y, height - radius)),
            size: radius * 2,
        }
    }

    for (const radius of [reach, reach * 0.75, reach / 2]) {
        let nearest: ReturnType<typeof atLandmark> | undefined
        let distance = Infinity
        function consider(x: number, y: number) {
            const shift = Math.hypot(x - landmark.x, y - landmark.y)
            if (shift > reach || shift >= distance) return
            for (let row = Math.floor(y - radius); row < y + radius; row++)
                for (let col = Math.floor(x - radius); col < x + radius; col++)
                    if (blocked.has(row * width + col)) return
            nearest = { x, y, size: radius * 2 }
            distance = shift
        }

        // The real centre can be fractional. Try it before aligning the box to tile edges.
        const anchor = atLandmark(radius)
        consider(anchor.x, anchor.y)
        if (nearest) return nearest
        const left = Math.max(0, Math.ceil(landmark.x - reach - radius))
        const top = Math.max(0, Math.ceil(landmark.y - reach - radius))
        const right = Math.min(width - 2 * radius, landmark.x + reach - radius)
        const bottom = Math.min(height - 2 * radius, landmark.y + reach - radius)
        for (let row = top; row <= bottom; row++)
            for (let col = left; col <= right; col++) consider(col + radius, row + radius)
        if (nearest) return nearest
    }

    // Keep an identifiable landmark even when every nearby tile is occupied.
    return atLandmark(reach / 2)
}

function terrainMarkerPosition(drawing: Area['drawing'], size: number) {
    const { width, height, road, trees, water } = drawing
    const terrain = new Int8Array(width * height)
    for (const cell of trees.length ? trees : water) terrain[cell] = 1
    if (trees.length) {
        for (const cell of water) terrain[cell] = -1
    }
    for (const cell of road) terrain[cell] = -1

    // Sample the symbol's whole footprint, keeping its edges inside this area.
    const radius = Math.ceil(size / 2)
    const step = Math.max(1, Math.floor(radius / 2))
    function score(x: number, y: number) {
        let coverage = 0
        for (let row = y - radius; row < y + radius; row++) {
            for (let col = x - radius; col < x + radius; col++) {
                const cell = terrain[row * width + col]!
                if (cell < 0) return -Infinity
                coverage += cell
            }
        }
        return coverage - Math.hypot(x - width / 2, y - height / 2) / (width + height)
    }

    let best = -Infinity
    let point: Vector2 | undefined
    for (let y = radius + 1; y < height - radius; y += step) {
        for (let x = radius + 1; x < width - radius; x += step) {
            const value = score(x, y)
            if (value > best) {
                point = { x, y }
                best = value
            }
        }
    }
    return point
}

export function overviewMarker(
    drawing: Area['drawing']
): (Vector2 & { name: Symbol; size: number }) | undefined {
    const { width, height, trees, water } = drawing
    const landmark = drawing.symbols.find(({ kind }) => kind !== 'building')
    const name = landmark
        ? symbols[landmark.kind]
        : trees.length
          ? 'trees'
          : water.length
            ? 'lake'
            : undefined
    if (!name) return
    const span = Math.min(width, height)
    if (landmark?.kind === 'town') {
        return { name, x: width / 2, y: height / 2, size: (span * 2.6) / pixelsPerTile }
    }
    const size = span * 0.2
    if (landmark) return { name, ...landmarkMarker(drawing, landmark, size) }
    const point = terrainMarkerPosition(drawing, size)
    if (point) return { name, ...point, size }
}

export function drawSurface(
    context: CanvasRenderingContext2D,
    drawing: Area['drawing'],
    mode: 'overview' | 'detail' | 'miniature'
) {
    const { width, water, trees, road } = drawing
    const scale = pixelsPerTile
    const color = (name: string) => mapColor(context.canvas, name)
    drawCells(context, trees, width, scale, color('forest'))
    drawCells(context, water, width, scale, color('water'))
    drawCells(context, road, width, scale, color('road'))
    if (mode === 'overview') {
        const marker = overviewMarker(drawing)
        if (marker) {
            mapSymbol(context, marker.name, marker.x * scale, marker.y * scale, marker.size * scale)
        }
    }
    // Keep the crossing visible even if a crowded landmark has to overlap it.
    drawBridges(context, drawing, mode !== 'detail')
    if (mode === 'overview') return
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
