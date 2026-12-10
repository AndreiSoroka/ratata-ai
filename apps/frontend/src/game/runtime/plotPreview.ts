import {
    compilePlot,
    type PlotArt,
    type PlotBlueprint,
    plotCoverArt,
    plotGround,
    type PlotPiece,
    plotPieceArt,
} from '@my-game-ratata/contracts'

import { drawFurnace } from './drawFurnace'
import { findTileset, type LoadedTileset, loadImage, loadTileset } from './tiledMapAssets'

const atlas = [
    { firstgid: 1, source: 'tilesets/MysticWoods/fences.json' },
    { firstgid: 198, source: 'tilesets/MysticWoods/objects.json' },
    { firstgid: 512, source: 'tilesets/KenneyTinyTown/town.json' },
    { firstgid: plotGround.stone, source: 'tilesets/Novogorod/paving.json' },
    { firstgid: plotGround.wood, source: 'tilesets/Novogorod/wooden.json' },
    { firstgid: plotGround.soil, source: 'tilesets/Novogorod/soil.json' },
    { firstgid: plotGround.threshold, source: 'tilesets/Novogorod/doorway.json' },
]

async function loadPreviewImages() {
    const [tilesets, chest, oven] = await Promise.all([
        Promise.all(atlas.map((source) => loadTileset('/game/map/', source))),
        loadImage('/game/map/assets/MysticWoods/objects/chest_01.png'),
        loadImage('/game/assets/world/oven/idle.png'),
    ])
    return { tilesets, chest, oven }
}

type PreviewImages = Awaited<ReturnType<typeof loadPreviewImages>>
let images: Promise<PreviewImages> | undefined
const requests = new WeakMap<HTMLCanvasElement, symbol>()

export function drawPlotTiles(
    context: CanvasRenderingContext2D,
    tilesets: readonly LoadedTileset[],
    art: PlotArt,
    x = 0,
    y = 0
): void {
    context.imageSmoothingEnabled = false
    for (const [index, gid] of art.tiles.entries()) {
        const sheet = findTileset(gid, tilesets)
        if (!sheet) continue
        const { columns, tilewidth, tileheight } = sheet.tileset
        const offset = gid - sheet.firstgid
        context.drawImage(
            sheet.image,
            (offset % columns) * tilewidth,
            Math.floor(offset / columns) * tileheight,
            tilewidth,
            tileheight,
            x + (index % art.columns) * 16,
            y + Math.floor(index / art.columns) * 16,
            16,
            16
        )
    }
}

/** Match the substrate underneath the transparent pixels of exported city walls. */
export function drawPlotPiece(
    context: CanvasRenderingContext2D,
    tilesets: readonly LoadedTileset[],
    plan: PlotBlueprint,
    piece: PlotPiece
): void {
    const x = piece.x * 16,
        y = piece.y * 16
    let ground: number | undefined
    if (piece.kind === 'window' || piece.kind === 'wall')
        ground = plan.house?.stone ? plotGround.stone : plotGround.wood
    if (piece.kind === 'entrance' || piece.kind === 'door') ground = plotGround.threshold
    if (ground) drawPlotTiles(context, tilesets, { columns: 1, tiles: [ground] }, x, y)
    drawPlotTiles(context, tilesets, plotPieceArt(piece, plan), x, y)
}

function drawPreviewPiece(
    context: CanvasRenderingContext2D,
    assets: PreviewImages,
    plan: PlotBlueprint,
    piece: PlotPiece
): void {
    const x = piece.x * 16,
        y = piece.y * 16
    switch (piece.kind) {
        case 'chest':
            context.drawImage(assets.chest, 0, 0, 16, 16, x, y, 16, 16)
            break
        case 'oven':
            context.drawImage(assets.oven, x, y - 16, 32, 32)
            break
        case 'furnace':
            context.save()
            context.translate(x, y - 16)
            drawFurnace(context, 'idle')
            context.restore()
            break
        case 'lock':
            context.fillStyle = '#371f16'
            context.fillRect(x + 5, y + 5, 6, 7)
            context.fillStyle = '#ffe398'
            context.fillRect(x + 6, y + 6, 4, 5)
            break
        default:
            drawPlotPiece(context, assets.tilesets, plan, piece)
    }
}

/** Works before a game scene exists, including in the blueprint library and Storybook. */
export async function drawPlotPreview(
    canvas: HTMLCanvasElement,
    plan: PlotBlueprint,
    showRoof = false
): Promise<void> {
    const request = Symbol()
    requests.set(canvas, request)
    canvas.width = plan.width * 16
    canvas.height = plan.height * 16
    const context = canvas.getContext('2d')
    if (!context) return
    images ??= loadPreviewImages().catch((error: unknown) => {
        images = undefined
        throw error
    })
    const assets = await images
    if (requests.get(canvas) !== request) return
    context.imageSmoothingEnabled = false
    for (const piece of compilePlot(plan)) drawPreviewPiece(context, assets, plan, piece)
    if (showRoof && plan.house) {
        const { x, y, width: columns } = plan.house
        drawPlotTiles(
            context,
            assets.tilesets,
            { tiles: plotCoverArt(plan), columns },
            x * 16,
            y * 16
        )
    }
}
