import type { PlotBlueprint, Vector2 } from '@my-game-ratata/contracts'
import { Canvas } from 'excalibur'

import { drawPlotPreview } from './plotPreview'

export interface PlotProjection extends Vector2 {
    blueprint: PlotBlueprint
    valid: boolean
    /** Optional cells from the most recent authoritative placement preview. */
    blocked?: readonly Vector2[] | undefined
}

/** Retain the outline even if a remote preview asset could not be loaded. */
export function plotProjectionGraphic({ blueprint, valid, blocked, x, y }: PlotProjection): Canvas {
    const width = blueprint.width * 16
    const height = blueprint.height * 16
    const preview = document.createElement('canvas')
    const ink = valid ? '#9ae798' : '#fa826a'
    const graphic = new Canvas({
        width: width + 2,
        height: height + 2,
        cache: true,
        smoothing: false,
        draw(ctx) {
            ctx.save()
            ctx.translate(1, 1)
            ctx.fillStyle = ink + '44'
            ctx.fillRect(0, 0, width, height)
            ctx.globalAlpha = 0.65
            ctx.drawImage(preview, 0, 0)
            ctx.globalAlpha = 1
            ctx.strokeStyle = ink
            ctx.lineWidth = 2
            ctx.strokeRect(0, 0, width, height)
            ctx.fillStyle = '#e84832aa'
            for (const cell of blocked ?? []) {
                ctx.fillRect((cell.x - x) * 16, (cell.y - y) * 16, 16, 16)
            }
            ctx.restore()
        },
    })
    void drawPlotPreview(preview, blueprint)
        .then(() => graphic.flagDirty())
        .catch(() => undefined)
    return graphic
}
