import type { PlotBlueprint, PlotPiece, PlotPieceKind } from './construction'

/** The same atlas references drive the map exporter, editor and live scene. */
export interface PlotArt {
    columns: number
    tiles: number[]
}

const town = 512
const furniture = 198
const tile = (gid: number): PlotArt => ({ columns: 1, tiles: [gid] })
const object = (columns: number, ...offsets: number[]): PlotArt => ({
    columns,
    tiles: offsets.map((offset) => furniture + offset),
})

export const plotGround = {
    stone: 1024,
    wood: 1025,
    soil: 1026,
    threshold: 1029,
}
const objects: Partial<Record<PlotPieceKind, PlotArt>> = {
    shelf: object(1, 44, 60),
    bed: object(1, 43, 59),
    table: object(3, 9, 10, 11),
    bench: object(2, 19, 20),
    dresser: object(1, 2),
    barrel: object(1, 3),
    tub: object(1, 1),
    crate: object(1, 5),
    jar: object(1, 4),
    sign: tile(town + 83),
    headstone: tile(204),
    path: tile(plotGround.stone),
    farm: {
        columns: 3,
        tiles: Array.from({ length: 9 }, (_, i) => plotGround.soil + (i % 3)),
    },
    passage: tile(plotGround.threshold),
}

function fenceArt(piece: PlotPiece, plan: PlotBlueprint): PlotArt {
    const joined = (dx: number, dy: number) =>
        plan.pieces.some(
            (p) =>
                p.kind === 'fence' &&
                p.x === piece.x + dx &&
                p.y === piece.y + dy
        )
    const north = joined(0, -1),
        south = joined(0, 1)
    const west = joined(-1, 0),
        east = joined(1, 0)
    if (!north && !south) {
        return tile(15)
    }
    if (!east && !west) {
        return tile(5)
    }
    // The center of the fence atlas contains T junctions and the four-way crossing.
    const row = north ? (south ? 4 : 8) : 0
    const column = east ? (west ? 3 : 2) : 4
    return tile(row + column)
}

function sideAt(x: number, width: number): number {
    return x === 0 ? 0 : x === width - 1 ? 2 : 1
}

function wallTile(stone: boolean, side: number): number {
    return town + (stone ? 76 : 72) + (side === 2 ? 3 : side)
}

function baseArt(piece: PlotPiece, plan: PlotBlueprint): PlotArt {
    if (piece.kind === 'fence') {
        return fenceArt(piece, plan)
    }
    return objects[piece.kind] ?? { columns: 1, tiles: [] }
}

export function plotPieceArt(piece: PlotPiece, plan: PlotBlueprint): PlotArt {
    const { house } = plan
    const props = baseArt(piece, plan)
    if (house === undefined) {
        return props
    }
    const { stone } = house
    switch (piece.kind) {
        case 'floor':
            return tile(stone ? plotGround.stone : plotGround.wood)
        case 'entrance':
        case 'door':
            return tile(town + (stone ? 78 : 74))
        case 'wall':
            return tile(wallTile(stone, sideAt(piece.x - house.x, house.width)))
        case 'partition':
            return tile(wallTile(stone, 1))
        case 'window':
            return tile(town + (stone ? 88 : 84))
        default:
            // Stateful fixtures (chests, ovens, locks) have their own live views.
            return props
    }
}

/** Roof and south facade in house-local row order, regardless of the yard offset. */
export function plotCoverArt(
    plan: PlotBlueprint,
    trimWindows = false
): number[] {
    const { house } = plan
    if (house === undefined) {
        return []
    }
    const { width, height, stone, red } = house
    const door = house.doorX - house.x
    const roofRows = Math.max(3, Math.floor(height * 0.55))
    const roof = town + (red ? 52 : 48)
    const gable = town + (red ? 67 : 63)
    const window = town + (stone ? 88 : 84)
    const entrance = town + (stone ? 78 : 74)
    const windows = plan.pieces.filter(
        (piece) => piece.kind === 'window' && piece.y === house.y + height - 1
    )
    const hasWindow = (x: number) =>
        (trimWindows && x > 0 && x < width - 1 && x % 3 === 1) ||
        windows.some((piece) => piece.x === x + house.x)
    return Array.from({ length: width * height }, (_, i) => {
        const x = i % width
        const y = Math.floor(i / width)
        const side = sideAt(x, width)
        if (y === height - 1 && x === door) {
            return entrance
        }
        if (y === height - 2 && hasWindow(x)) {
            return window
        }
        if (y === roofRows - 1 && x === door) {
            return gable
        }
        if (y < roofRows) {
            return roof + (y === 0 ? 0 : 12) + side
        }
        return wallTile(stone, side)
    })
}
