import type { CartographySurfaceDrawing, Vector2 } from '@my-game-ratata/contracts'

import type { kenneyCartographySymbols } from '@/shared/ui/external'

type Drawing = CartographySurfaceDrawing
type Landmark = Drawing['symbols'][number]
export type SurfaceMode = 'overview' | 'detail' | 'miniature'
export type MapSymbol = keyof typeof kenneyCartographySymbols
type Stamp = Vector2 & { name: MapSymbol; size: number }

const landmarks = {
    town: 'town',
    mine: 'mine',
    dungeon: 'tower',
    ruins: 'ruins',
    building: 'house',
} as const
const stampSizes = {
    overview: { town: 0.32, building: 0.15, mine: 0.2, dungeon: 0.2, ruins: 0.2 },
    miniature: { town: 0.235, building: 0.15, mine: 0.2, dungeon: 0.2, ruins: 0.2 },
    detail: { town: 0.15, building: 0.083, mine: 0.14, dungeon: 0.11, ruins: 0.095 },
}

// A summed-area table makes clearance and tree-density queries constant time,
// including for large stamps and crowded settlements.
function coverage({ width, height }: Drawing, cells: number[]) {
    const stride = width + 1
    const sums = new Int32Array(stride * (height + 1))
    for (const cell of cells) sums[cell + Math.floor(cell / width) + stride + 1] = 1
    for (let i = stride + 1; i < sums.length; i++) {
        if (i % stride)
            sums[i] = sums[i]! + sums[i - 1]! + sums[i - stride]! - sums[i - stride - 1]!
    }
    return (x: number, y: number, r: number) => {
        const top = Math.floor(y - r) * stride
        const bottom = Math.ceil(y + r) * stride
        const left = Math.floor(x - r)
        const right = Math.ceil(x + r)
        return sums[bottom + right]! - sums[top + right]! - sums[bottom + left]! + sums[top + left]!
    }
}

// On the town overview omit local courtyards only if straight through-streets
// account for every exit. Keep winding roads, crossings and all local detail.
export function overviewRoads(drawing: Drawing) {
    const { road, water, width, height, symbols } = drawing
    if (
        !symbols.some((s) => s.kind === 'town') ||
        (water.length && road.some((cell) => water.includes(cell)))
    )
        return road
    const columns = new Uint16Array(width)
    const rows = new Uint16Array(height)
    for (const cell of new Set(road)) {
        columns[cell % width]!++
        rows[Math.floor(cell / width)]!++
    }
    const through = road.filter(
        (cell) => columns[cell % width] === height || rows[Math.floor(cell / width)] === width
    )
    const exits = road.filter(
        (cell) =>
            cell < width ||
            cell >= width * (height - 1) ||
            cell % width === 0 ||
            cell % width === width - 1
    )
    return through.length && exits.every((cell) => through.includes(cell)) ? through : road
}

function stampBoard(drawing: Drawing, mode: SurfaceMode) {
    const { width, height, road, water } = drawing
    const compact = mode !== 'detail'
    const span = Math.min(width, height)
    const stamps: Stamp[] = []
    const terrain = [...road, ...water]
    const blocked = coverage(drawing, terrain)
    const obstacles = new Set(terrain)
    const occupied = (x: number, y: number) => obstacles.has(Math.floor(y) * width + Math.floor(x))
    function free(x: number, y: number, r: number) {
        return stamps.every((s) => Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) >= s.size / 2 + r)
    }

    return { drawing, mode, compact, span, stamps, free, occupied, blocked }
}
type Board = ReturnType<typeof stampBoard>

function nearestClearing(board: Board, landmark: Landmark, reach: number, radius: number) {
    const {
        drawing: { width, height },
        occupied,
        blocked,
        free,
    } = board
    const keepSide =
        landmark.kind !== 'town' &&
        landmark.kind !== 'building' &&
        !occupied(landmark.x, landmark.y)
    let best: Vector2 | undefined
    let distance = Infinity
    function consider(x: number, y: number) {
        const d = Math.hypot(x - landmark.x, y - landmark.y)
        if (d >= distance || d > reach || blocked(x, y, radius) || !free(x, y, radius)) return
        // Shrink in a tight clearing before moving across a road or river.
        if (keepSide && d > radius) {
            for (let i = 0.5; i < d; i += 0.5) {
                const t = i / d
                if (occupied(landmark.x + (x - landmark.x) * t, landmark.y + (y - landmark.y) * t))
                    return
            }
        }
        best = { x, y }
        distance = d
    }
    const anchor = {
        x: Math.max(radius, Math.min(landmark.x, width - radius)),
        y: Math.max(radius, Math.min(landmark.y, height - radius)),
    }
    consider(anchor.x, anchor.y)
    if (!best) {
        const left = Math.max(0, Math.ceil(landmark.x - reach - radius))
        const top = Math.max(0, Math.ceil(landmark.y - reach - radius))
        const right = Math.min(width - 2 * radius, landmark.x + reach - radius)
        const bottom = Math.min(height - 2 * radius, landmark.y + reach - radius)
        for (let row = top; row <= bottom; row++)
            for (let col = left; col <= right; col++) consider(col + radius, row + radius)
    }

    return best
}

function place(board: Board, landmark: Landmark, size: number, name: MapSymbol) {
    const {
        span,
        mode,
        stamps,
        free,
        drawing: { symbols, width, height },
    } = board
    const town = landmark.kind === 'town'
    const house = landmark.kind === 'building'
    const townReach = span * (mode === 'overview' ? 0.4 : 0.3)
    const reach = town ? townReach : house ? size * 0.65 : size / 2
    const padding = town ? span * (mode === 'overview' ? 0.024 : 0.01) : 0
    // Save enough space for a descent immediately beside a mine.
    const closeEntrance =
        landmark.kind === 'mine' &&
        symbols.some(
            (s) => s.kind === 'dungeon' && Math.hypot(s.x - landmark.x, s.y - landmark.y) < size
        )
    const factors = closeEntrance ? [0.5, 0.375] : [1, 0.75, 0.5, 0.375]
    for (const factor of factors) {
        const point = nearestClearing(board, landmark, reach, (size * factor) / 2 + padding)
        if (point) {
            stamps.push({ ...point, name, size: size * factor })
            return
        }
    }
    if (!house && !town) placeFallback(landmark, name, size / 4)
    function placeFallback(site: Landmark, symbol: MapSymbol, r: number) {
        const x = Math.max(r, Math.min(site.x, width - r))
        const y = Math.max(r, Math.min(site.y, height - r))
        if (free(x, y, r)) stamps.push({ x, y, name: symbol, size: r * 2 })
    }
}

function treeSymbol(count: number, style: number): MapSymbol {
    if (count < 3 || style === 1) return 'pine'
    if (style < 4) return 'trees'
    return style < 6 ? 'spire' : 'grove'
}

function placeForest(board: Board) {
    const { span, drawing, compact, free, blocked, stamps } = board
    const { width, height, trees } = drawing
    const density = coverage(drawing, trees)
    const r = Math.max(1, Math.round(span * (compact ? 0.095 : 0.055)))
    const step = Math.max(1, Math.floor(r / 2))
    const candidates = []
    for (let y = r + 1; y < height - r; y += step) {
        for (let x = r + 1; x < width - r; x += step) {
            const count = density(x, y, r)
            if (count && !blocked(x, y, r)) candidates.push({ x, y, count })
        }
    }
    const limit = compact
        ? Math.min(4, Math.ceil(trees.length / 45))
        : Math.min(14, Math.ceil(trees.length / 10))
    let planted = 0
    for (const { x, y, count } of candidates.sort((a, b) => b.count - a.count)) {
        if (!free(x, y, r + step)) continue
        const style = (x * 3 + y * 7 + count) % 9
        const name = treeSymbol(count, style)
        stamps.push({ x, y, name, size: r * (style % 2 ? 1.7 : 2) })
        if (++planted >= limit) break
    }
}

function placeCompass({ span, compact, drawing: { width }, free, blocked, stamps }: Board) {
    const size = span * (compact ? 0.3 : 0.13)
    const r = size / 2
    for (const x of [width - r - span * 0.04, r + span * 0.04]) {
        const y = r + span * 0.04
        if (!blocked(x, y, r) && free(x, y, r)) {
            stamps.push({ name: 'compass', x, y, size })
            break
        }
    }
}

function placeLandmarks(board: Board) {
    const { drawing, mode, span, stamps, free } = board
    for (const kind of ['mine', 'dungeon', 'town', 'ruins', 'building'] as const) {
        const sites = drawing.symbols.filter((s) => s.kind === kind)
        const size = span * stampSizes[mode][kind]
        for (const site of sites) {
            if (kind === 'building' && !free(site.x, site.y, size * 0.58)) continue
            const name = kind === 'building' && Math.floor(site.x) % 2 ? 'cottage' : landmarks[kind]
            place(board, site, size, name)
            if (mode === 'overview' && kind === 'ruins' && stamps.some((s) => s.name === 'ruins'))
                break
        }
    }
}

export function surfaceStamps(drawing: Drawing, mode: SurfaceMode, compass = false) {
    const board = stampBoard(drawing, mode)
    placeLandmarks(board)
    if (compass) placeCompass(board)
    if (drawing.trees.length) placeForest(board)
    return board.stamps
}
