import type { ItemId } from '@my-game-ratata/contracts'
import { Canvas, GraphicsGroup, type ImageSource, vec } from 'excalibur'

import { hotbarGlyphs } from '@/entities/quick-actions'

export type WorkBadgeIcon = { itemId: ItemId } | { glyph: string }

const iconSize = 18
const barWidth = 24
const barHeight = 4
const barGap = 2
const fillWidth = barWidth - 2
export const workBadgeHeight = iconSize + barGap + barHeight

export function workProgress(startedAt: number, completesAt: number, now: number): number {
    const duration = completesAt - startedAt
    return duration > 0 ? Math.max(0, Math.min(1, (now - startedAt) / duration)) : 0
}

export class WorkBadgeGraphics {
    private readonly icons = new Map<string, Canvas | GraphicsGroup>()
    private readonly bars = new Map<number, Canvas>()
    private readonly badges = new Map<string, GraphicsGroup>()

    public constructor(private readonly itemImages: ReadonlyMap<ItemId, ImageSource>) {}

    public get(icon: WorkBadgeIcon, progress?: number): Canvas | GraphicsGroup {
        const key = 'itemId' in icon ? icon.itemId : icon.glyph
        let graphic = this.icons.get(key)
        if (!graphic) {
            graphic = this.createIcon(icon)
            this.icons.set(key, graphic)
        }
        if (progress === undefined) return graphic
        const width = Math.floor(fillWidth * progress)
        const badgeKey = `${key}:${String(width)}`
        let badge = this.badges.get(badgeKey)
        if (!badge) {
            badge = new GraphicsGroup({
                members: [
                    { offset: vec((barWidth - iconSize) / 2, 0), graphic },
                    { offset: vec(0, iconSize + barGap), graphic: this.progressBar(width) },
                ],
            })
            this.badges.set(badgeKey, badge)
        }
        return badge
    }

    private progressBar(width: number): Canvas {
        let bar = this.bars.get(width)
        if (!bar) {
            bar = new Canvas({
                width: barWidth,
                height: barHeight,
                cache: true,
                smoothing: false,
                draw(context) {
                    context.fillStyle = '#e5cc97'
                    context.fillRect(0, 0, barWidth, barHeight)
                    context.fillStyle = '#253230'
                    context.fillRect(1, 1, fillWidth, barHeight - 2)
                    context.fillStyle = '#ffd879'
                    context.fillRect(1, 1, width, barHeight - 2)
                },
            })
            this.bars.set(width, bar)
        }
        return bar
    }

    private createIcon(icon: WorkBadgeIcon): Canvas | GraphicsGroup {
        if ('glyph' in icon) return badgePlate(icon.glyph)
        const image = this.itemImages.get(icon.itemId)
        if (!image) return badgePlate(hotbarGlyphs.pommel_strike)
        return new GraphicsGroup({
            members: [
                { offset: vec(0, 0), graphic: badgePlate() },
                {
                    offset: vec(3, 3),
                    graphic: image.toSprite({ destSize: { width: 12, height: 12 } }),
                },
            ],
        })
    }
}

function badgePlate(glyph?: string): Canvas {
    return new Canvas({
        width: iconSize,
        height: iconSize,
        cache: true,
        smoothing: false,
        draw(context) {
            context.beginPath()
            context.arc(9, 9, 8, 0, 2 * Math.PI)
            context.fillStyle = '#253230'
            context.fill()
            context.strokeStyle = '#e5cc97'
            context.stroke()
            if (glyph) {
                context.fillStyle = '#fff2cf'
                context.font = '12px system-ui, sans-serif'
                context.textAlign = 'center'
                context.textBaseline = 'middle'
                context.fillText(glyph, 9, 9)
            }
        },
    })
}
