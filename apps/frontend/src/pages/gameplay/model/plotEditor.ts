import {
    compilePlot,
    minimumPlotLevel,
    type PlotBlueprint,
    plotCatalog,
    plotCells,
    plotCost,
    plotError,
    type PlotHouse,
    plotMaterials,
    type PlotPiece,
    type PlotPieceKind,
    readPlotBlueprint,
    type Vector2,
} from '@my-game-ratata/contracts'

import { gameLocale, itemName, tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'

export const tools = [
    'partition',
    'passage',
    'door',
    'lock',
    'window',
    'bed',
    'shelf',
    'table',
    'bench',
    'chest',
    'dresser',
    'barrel',
    'crate',
    'tub',
    'jar',
    'sign',
    'fence',
    'headstone',
    'path',
    'farm',
    'oven',
    'furnace',
] as const
export type Tool = (typeof tools)[number] | 'erase' | 'move'
export const pieceLabel = (kind: PlotPieceKind) =>
    gameLocale.value === 'en' ? plotCatalog[kind].en : plotCatalog[kind].name

export function defaultHouse(width: number, height: number): PlotHouse {
    const w = Math.min(width, 5)
    return {
        x: 0,
        y: 0,
        width: w,
        height: Math.min(height, 5),
        doorX: Math.floor(w / 2),
        red: false,
        stone: false,
    }
}

export function hut(): PlotBlueprint {
    return {
        version: 1,
        name: tGame('game.construction.hut'),
        width: 6,
        height: 6,
        house: defaultHouse(6, 6),
        pieces: [
            { id: 'bed', kind: 'bed', x: 1, y: 1 },
            { id: 'chest', kind: 'chest', x: 3, y: 1 },
            { id: 'window', kind: 'window', x: 1, y: 4 },
        ],
    }
}

export const planLevel = minimumPlotLevel

export function estimate(plan: PlotBlueprint) {
    const cost = plotCost(compilePlot(plan))
    return plotMaterials
        .filter((id) => cost[id])
        .map((id) => `${itemName(id)} × ${cost[id]}`)
        .join(' · ')
}

export function pieceAt(plan: PlotBlueprint, point: Vector2): PlotPiece | undefined {
    return plan.pieces.find((piece) =>
        plotCells(piece).some(({ x, y }) => x === point.x && y === point.y)
    )
}

function rewriteSign(plan: PlotBlueprint, previous: PlotPiece, input: string): PlotBlueprint {
    const text = input.trim()
    if (!text || text === previous.text) return plan
    return {
        ...plan,
        pieces: plan.pieces.map((piece) => (piece.id === previous.id ? { ...piece, text } : piece)),
    }
}

export function paint(
    plan: PlotBlueprint,
    point: Vector2,
    tool: Tool,
    text: string,
    moving?: string
): PlotBlueprint {
    const previous = pieceAt(plan, point)
    if (tool === 'erase') {
        return previous
            ? { ...plan, pieces: plan.pieces.filter(({ id }) => id !== previous.id) }
            : plan
    }
    if (tool === 'sign' && previous?.kind === 'sign') return rewriteSign(plan, previous, text)
    if (previous && previous.id !== moving) return plan
    const piece =
        tool === 'move'
            ? plan.pieces.find(({ id }) => id === moving)
            : { id: createRandomId(), kind: tool, ...(tool === 'sign' && { text: text.trim() }) }
    if (!piece) return plan
    const next = { ...piece, ...point }
    const rest = plan.pieces.filter(({ id }) => id !== next.id)
    const other = { ...plan, pieces: rest }
    if (plotCells(next).some((p) => p.x >= plan.width || p.y >= plan.height || pieceAt(other, p)))
        return plan
    return { ...plan, pieces: [...rest, next] }
}

const storageKey = 'ratata.blueprints.v1'
export function decodePlan(value: unknown): PlotBlueprint | undefined {
    const result = readPlotBlueprint(value)
    return result && !plotError(result) ? result : undefined
}

export function loadLibrary(): PlotBlueprint[] {
    try {
        const list: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
        return Array.isArray(list) ? list.flatMap((value) => decodePlan(value) ?? []) : []
    } catch {
        return []
    }
}

export function savePlan(plan: PlotBlueprint): PlotBlueprint[] {
    const checked = decodePlan(plan)
    if (!checked) throw new Error('Invalid blueprint')
    const plans = [checked, ...loadLibrary().filter(({ name }) => name !== checked.name)]
    localStorage.setItem(storageKey, JSON.stringify(plans))
    return plans
}

export function exportPlan(plan: PlotBlueprint): void {
    const file = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = plan.name + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 0)
}
