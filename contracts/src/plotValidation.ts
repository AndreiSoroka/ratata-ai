import {
    houseCell,
    type PlotBlueprint,
    plotCatalog,
    plotCells,
    type PlotHouse,
    type PlotPiece,
    type PlotPieceKind,
} from './construction.ts'
import type { Vector2 } from './index'

type RecordValue = Record<string, unknown>
function record(value: unknown): value is RecordValue {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function integer(value: unknown): value is number {
    return (
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value <= 20
    )
}
function point(data: RecordValue) {
    const { x, y } = data
    return integer(x) && integer(y) ? { x, y } : undefined
}
function dimensions(data: RecordValue, min: number) {
    const { width, height } = data
    return integer(width) && integer(height) && width >= min && height >= min
        ? { width, height }
        : undefined
}
function readHouse(data: unknown): PlotHouse | undefined {
    if (!record(data)) {
        return undefined
    }
    const pos = point(data),
        size = dimensions(data, 4)
    const { doorX, red, stone } = data
    if (
        pos === undefined ||
        size === undefined ||
        !integer(doorX) ||
        typeof red !== 'boolean' ||
        typeof stone !== 'boolean'
    ) {
        return undefined
    }
    return { ...pos, ...size, doorX, red, stone }
}
function plainText(value: unknown, max: number): value is string {
    return (
        typeof value === 'string' &&
        value.length <= max &&
        value.trim().length > 0 &&
        Array.from(value).every((c) => c.charCodeAt(0) >= 32)
    )
}
function editable(value: unknown): value is PlotPieceKind {
    return (
        typeof value === 'string' &&
        Object.prototype.hasOwnProperty.call(plotCatalog, value) &&
        !['wall', 'floor', 'entrance', 'roof', 'foundation'].includes(value)
    )
}
function readPiece(value: unknown): PlotPiece | undefined {
    if (!record(value)) {
        return undefined
    }
    const pos = point(value)
    const { kind, id, text } = value
    if (
        pos === undefined ||
        !editable(kind) ||
        typeof id !== 'string' ||
        !/^[\w:-]{1,80}$/u.test(id)
    ) {
        return undefined
    }
    if (text === undefined) {
        return { ...pos, id, kind }
    }
    if (kind !== 'sign' || !plainText(text, 100)) {
        return undefined
    }
    return { ...pos, id, kind, text: text.trim() }
}

/** Strip unknown fields, including trusted city anchors, costs, stocks and collider overrides. */
export function readPlotBlueprint(value: unknown): PlotBlueprint | undefined {
    if (!record(value) || value['version'] !== 1) {
        return undefined
    }
    const size = dimensions(value, 3)
    const { name, pieces, house } = value
    if (
        size === undefined ||
        !plainText(name, 48) ||
        !Array.isArray(pieces) ||
        pieces.length > 300
    ) {
        return undefined
    }
    const result: PlotBlueprint = {
        version: 1,
        ...size,
        name: name.trim(),
        pieces: [],
    }
    if (house !== undefined) {
        const h = readHouse(house)
        if (h === undefined) {
            return undefined
        }
        result.house = h
    }
    for (const input of pieces) {
        const p = readPiece(input)
        if (p === undefined) {
            return undefined
        }
        result.pieces.push(p)
    }
    return result
}
function houseError(plan: PlotBlueprint) {
    const h = plan.house
    if (h === undefined) {
        return
    }
    if (h.x + h.width > plan.width || h.y + h.height > plan.height) {
        return 'Дом выходит за границы участка.'
    }
    if (h.doorX <= h.x || h.doorX >= h.x + h.width - 1) {
        return 'Вход должен быть на южной стене между углами.'
    }
    return undefined
}
function allowedCell(kind: PlotPieceKind, cell: ReturnType<typeof houseCell>) {
    if (kind === 'lock') {
        return cell === 'entrance'
    }
    if (kind === 'window') {
        return cell === 'wall'
    }
    if (
        ['partition', 'door', 'passage', 'bed', 'shelf', 'dresser'].includes(
            kind
        )
    ) {
        return cell === 'inside'
    }
    if (['path', 'farm', 'fence', 'sign', 'headstone'].includes(kind)) {
        return cell === 'yard'
    }
    return cell === 'inside' || cell === 'yard'
}
function arrangement(plan: PlotBlueprint) {
    const occupied = new Set<number>(),
        ids = new Set<string>()
    for (const p of plan.pieces) {
        if (ids.has(p.id)) {
            return 'У предметов должны быть разные идентификаторы.'
        }
        ids.add(p.id)
        const zone = houseCell(plan.house, p.x, p.y)
        if (!allowedCell(p.kind, zone)) {
            return 'Предмет находится в неподходящей части участка.'
        }
        for (const { x, y } of plotCells(p)) {
            if (x >= plan.width || y >= plan.height) {
                return 'Предмет выходит за границы участка.'
            }
            const key = y * plan.width + x
            if (occupied.has(key) || houseCell(plan.house, x, y) !== zone) {
                return 'Предметы пересекаются со стеной или друг с другом.'
            }
            occupied.add(key)
        }
    }
    return undefined
}
const offsets = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
] as const
function interiorBlocked(plan: PlotBlueprint) {
    const h = plan.house
    const fixed = new Set(
        plan.pieces
            .filter((p) => plotCatalog[p.kind].solid)
            .flatMap((p) => plotCells(p).map(({ x, y }) => y * plan.width + x))
    )
    const free = (x: number, y: number) =>
        x >= 0 &&
        y >= 0 &&
        x < plan.width &&
        y < plan.height &&
        houseCell(h, x, y) !== 'wall' &&
        !fixed.has(y * plan.width + x)
    const doors = plan.pieces.filter((p) => p.kind === 'door')
    if (doors.some((p) => !free(p.x, p.y - 1) || !free(p.x, p.y + 1))) {
        return 'Оставьте проход с обеих сторон двери.'
    }
    if (h === undefined) {
        return
    }
    const y = h.y + h.height - 1
    if (
        !free(h.doorX, y - 1) ||
        (y + 1 < plan.height && !free(h.doorX, y + 1))
    ) {
        return 'Освободите вход в дом.'
    }
    const reached = visit({ x: h.doorX, y }, free, plan.width)
    for (let dy = h.y + 1; dy < y; dy++) {
        for (let x = h.x + 1; x < h.x + h.width - 1; x++) {
            if (free(x, dy) && !reached.has(dy * plan.width + x)) {
                return 'В комнате нет прохода к выходу.'
            }
        }
    }
    const inaccessible = plan.pieces.some(
        (p) =>
            houseCell(h, p.x, p.y) === 'inside' &&
            plotCatalog[p.kind].solid &&
            p.kind !== 'partition' &&
            !plotCells(p).some((cell) =>
                offsets.some(([dx, dy]) => free(cell.x + dx, cell.y + dy))
            )
    )
    if (inaccessible) {
        return 'К мебели нужен свободный подход.'
    }
    return undefined
}
function visit(
    start: Vector2,
    free: (x: number, y: number) => boolean,
    width: number
) {
    const queue = [start],
        seen = new Set([start.y * width + start.x])
    for (const cell of queue) {
        for (const [dx, dy] of offsets) {
            const x = cell.x + dx,
                y = cell.y + dy,
                key = y * width + x
            if (!free(x, y) || seen.has(key)) {
                continue
            }
            seen.add(key)
            queue.push({ x, y })
        }
    }
    return seen
}
export function plotError(plan: PlotBlueprint): string | undefined {
    if (readPlotBlueprint(plan) === undefined) {
        return 'Проверьте название, размеры и детали чертежа.'
    }
    if (plan.house === undefined && plan.pieces.length === 0) {
        return 'Добавьте дом или обустройте двор.'
    }
    if (plan.width * plan.height > 300) {
        return 'Площадь участка превышает 300 клеток.'
    }
    return houseError(plan) ?? arrangement(plan) ?? interiorBlocked(plan)
}
