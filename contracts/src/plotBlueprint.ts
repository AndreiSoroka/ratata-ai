import {
    type PlotBlueprint,
    plotCatalog,
    type PlotCost,
    type PlotHouse,
    plotMaterials,
    type PlotPiece,
    type PlotPieceKind,
} from './construction.ts'

export function plotPieceCost(piece: PlotPiece): PlotCost {
    if (piece.kind === 'wall' && piece.stone === true) {
        return { stone: 1 }
    }
    return plotCatalog[piece.kind].cost
}

export function plotCost(pieces: readonly PlotPiece[]): PlotCost {
    const cost: PlotCost = {}
    for (const piece of pieces) {
        const required = plotPieceCost(piece)
        for (const material of plotMaterials) {
            const amount = required[material]
            if (amount !== undefined) {
                cost[material] = (cost[material] ?? 0) + amount
            }
        }
    }
    return cost
}

export function plotCells(piece: PlotPiece) {
    const { width, height } = plotCatalog[piece.kind]
    return Array.from({ length: width * height }, (_, i) => ({
        x: piece.x + (i % width),
        y: piece.y + Math.floor(i / width),
    }))
}

export function houseCell(h: PlotHouse | undefined, x: number, y: number) {
    if (
        h === undefined ||
        x < h.x ||
        y < h.y ||
        x >= h.x + h.width ||
        y >= h.y + h.height
    ) {
        return 'yard'
    }
    if (x === h.doorX && y === h.y + h.height - 1) {
        return 'entrance'
    }
    return x === h.x ||
        y === h.y ||
        x === h.x + h.width - 1 ||
        y === h.y + h.height - 1
        ? 'wall'
        : 'inside'
}

export function plotStage(kind: PlotPieceKind): number {
    if (kind === 'foundation') {
        return 0
    }
    if (kind === 'floor') {
        return 1
    }
    if (['wall', 'window'].includes(kind)) {
        return 2
    }
    if (kind === 'entrance') {
        return 3
    }
    if (kind === 'roof') {
        return 4
    }
    if (['partition', 'passage', 'door'].includes(kind)) {
        return 5
    }
    if (['path', 'fence', 'farm', 'sign', 'headstone'].includes(kind)) {
        return 7
    }
    return 6
}

/** Generated ids use a reserved prefix. User piece ids survive rearrangement. */
export function compilePlot(plan: PlotBlueprint): PlotPiece[] {
    const out = plan.pieces.map((p) => ({ ...p }))
    const h = plan.house
    if (h === undefined) {
        return out.sort(order)
    }
    const windows = new Set(
        out
            .filter((p) => p.kind === 'window')
            .map((p) => p.y * plan.width + p.x)
    )
    out.push({ kind: 'foundation', id: '@foundation', x: h.x, y: h.y })
    for (let y = h.y; y < h.y + h.height; y++) {
        for (let x = h.x; x < h.x + h.width; x++) {
            if (windows.has(y * plan.width + x)) {
                continue
            }
            const cell = houseCell(h, x, y)
            const kind =
                cell === 'inside'
                    ? 'floor'
                    : cell === 'entrance'
                      ? 'entrance'
                      : 'wall'
            out.push({
                kind,
                id: '@' + kind + '-' + String(x) + '-' + String(y),
                x,
                y,
                ...(kind === 'wall' && h.stone ? { stone: true } : {}),
            })
        }
    }
    out.push({ kind: 'roof', id: '@roof', x: h.x, y: h.y })
    return out.sort(order)
}
function order(a: PlotPiece, b: PlotPiece) {
    const stage = plotStage(a.kind) - plotStage(b.kind)
    if (stage !== 0) {
        return stage
    }
    return a.y !== b.y ? a.y - b.y : a.x - b.x
}
