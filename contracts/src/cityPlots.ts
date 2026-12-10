import { chapelCemetery } from './chapelCemetery.ts'
import type { PlotBlueprint, PlotPiece, PlotPieceKind } from './construction'
import { worldSignMessages } from './worldSignText.ts'

type Cell = [x: number, y: number]
type Decoration = 'plant' | 'memorial'
type Furnishing = [kind: PlotPieceKind | Decoration, ...cell: Cell]

interface CityLayout {
    key: string
    kind: string
    nameKey: string
    size: Cell
    doorX?: number
    stone?: boolean
    red?: boolean
    closed?: boolean
    furnishings: Furnishing[]
    service: Cell
    guest?: Cell
    chapel?: {
        size: Cell
        house: Cell
        bell: Cell
        tower: Cell
        cemetery: Cell
    }
}

/** All positions are relative to the plot, including the chapel annexes.
 * Service anchors and authored decorations are never accepted from a player. */
export function cityPlot(layout: CityLayout) {
    const { key, kind, nameKey, chapel, service, guest } = layout
    const [width, height] = layout.size
    const [plotWidth, plotHeight] = chapel?.size ?? layout.size
    const [x, y] = chapel?.house ?? [0, 0]
    const house = {
        x,
        y,
        width,
        height,
        doorX: layout.doorX ?? x + Math.floor(width / 2),
        stone: layout.stone ?? false,
        red: layout.red ?? false,
    }
    const name = worldSignMessages[nameKey]?.[0]
    if (name === undefined) {
        throw new Error(`Missing city plot name: ${nameKey}`)
    }
    const { pieces, decorations } = plotFurnishings(key, layout.furnishings)
    const blueprint: PlotBlueprint = {
        version: 1,
        name,
        house,
        pieces,
        width: plotWidth,
        height: plotHeight,
    }
    return {
        key,
        kind,
        nameKey,
        name,
        blueprint,
        decorations,
        service,
        guest,
        chapel,
        w: width,
        h: height,
        doorState: layout.closed === true ? 'closed' : 'open',
    }
}

export function editableCityBlueprint(
    plot: ReturnType<typeof cityPlot>
): PlotBlueprint {
    const plan: PlotBlueprint = {
        ...plot.blueprint,
        pieces: plot.blueprint.pieces.map((piece) => ({ ...piece })),
    }
    if (plot.blueprint.house !== undefined) {
        plan.house = { ...plot.blueprint.house }
    }
    if (plot.chapel !== undefined) {
        const [left, top] = plot.chapel.cemetery
        for (const piece of chapelCemetery.pieces) {
            plan.pieces.push({ ...piece, x: left + piece.x, y: top + piece.y })
        }
    }
    return plan
}

function plotFurnishings(key: string, furnishings: Furnishing[]) {
    const pieces: PlotPiece[] = []
    const decorations: Array<{
        index: number
        kind: Decoration
        x: number
        y: number
    }> = []
    for (const [index, [kind, x, y]] of furnishings.entries()) {
        if (kind === 'plant' || kind === 'memorial') {
            decorations.push({ index, kind, x, y })
        } else {
            pieces.push({ id: `${key}-${String(index)}`, kind, x, y })
        }
    }
    return { pieces, decorations }
}

const common: Furnishing[] = [
    ['shelf', 1, 1],
    ['table', 1, 3],
]
const storage = (x: number): Furnishing[] => [
    ['dresser', x, 1],
    ['barrel', x, 2],
]

// Order preserves the public building, door and service IDs in existing worlds.
export const cityPlots = [
    cityPlot({
        key: 'guild',
        kind: 'guild',
        nameKey: 'authored.sign.guild.name',
        size: [11, 10],
        stone: true,
        service: [5, 5],
        furnishings: [...common, ...storage(9), ['plant', 9, 7]],
    }),
    cityPlot({
        key: 'chapel',
        kind: 'chapel',
        nameKey: 'authored.sign.chapel.name',
        size: [8, 11],
        stone: true,
        red: true,
        service: [4, 9],
        chapel: {
            size: [20, 15],
            house: [0, 4],
            tower: [3, 0],
            cemetery: [10, 4],
            bell: [3, 7],
        },
        furnishings: [
            ['shelf', 1, 5],
            ['bench', 1, 7],
            ['memorial', 6, 5],
            ['barrel', 6, 6],
            ['plant', 6, 12],
        ],
    }),
    cityPlot({
        key: 'library',
        kind: 'library',
        nameKey: 'authored.sign.library.name',
        size: [10, 9],
        stone: true,
        service: [5, 4],
        furnishings: [...common, ['shelf', 8, 1], ['plant', 8, 6]],
    }),
    cityPlot({
        key: 'inn',
        kind: 'inn',
        nameKey: 'authored.sign.tavern.name',
        size: [11, 9],
        red: true,
        service: [5, 4],
        guest: [7, 4],
        furnishings: [...common, ['bed', 9, 1], ['plant', 9, 6]],
    }),
    cityPlot({
        key: 'workshop',
        kind: 'workshop',
        nameKey: 'authored.sign.workshops.name',
        size: [8, 8],
        service: [4, 4],
        furnishings: [...common, ...storage(6), ['plant', 6, 5]],
    }),
    cityPlot({
        key: 'smithy',
        kind: 'smithy',
        nameKey: 'authored.sign.forge.name',
        size: [9, 9],
        stone: true,
        service: [4, 4],
        furnishings: [...common, ...storage(7), ['furnace', 6, 6]],
    }),
    cityPlot({
        key: 'shop',
        kind: 'shop',
        nameKey: 'authored.sign.shop.name',
        size: [10, 8],
        service: [5, 4],
        furnishings: [...common, ...storage(8), ['plant', 8, 5]],
    }),
    cityPlot({
        key: 'herbalist',
        kind: 'home',
        nameKey: 'authored.map.herbalistHouse.name',
        size: [8, 8],
        red: true,
        service: [4, 4],
        furnishings: [...common, ['bed', 6, 1], ['plant', 6, 5]],
    }),
    cityPlot({
        key: 'baker',
        kind: 'home',
        nameKey: 'authored.map.bakerHouse.name',
        size: [8, 8],
        red: true,
        closed: true,
        service: [4, 4],
        furnishings: [...common, ['bed', 6, 1], ['oven', 5, 5]],
    }),
    cityPlot({
        key: 'cartographer',
        kind: 'home',
        nameKey: 'authored.map.cartographerHouse.name',
        size: [9, 8],
        service: [4, 4],
        furnishings: [...common, ['bed', 7, 1], ['plant', 7, 5]],
    }),
    cityPlot({
        key: 'weaver',
        kind: 'home',
        nameKey: 'authored.map.weaverHouse.name',
        size: [9, 8],
        closed: true,
        service: [4, 4],
        furnishings: [...common, ['bed', 7, 1], ['plant', 7, 5]],
    }),
]

export const barnPlot = cityPlot({
    key: 'farm',
    kind: 'farm',
    nameKey: 'authored.map.farmBarn.name',
    size: [7, 7],
    service: [3, 3],
    furnishings: [
        ['shelf', 1, 1],
        ['bench', 1, 3],
        ...storage(5),
        ['plant', 5, 4],
    ],
})
