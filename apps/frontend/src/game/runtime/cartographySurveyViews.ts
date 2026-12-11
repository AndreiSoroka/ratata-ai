import type { CharacterSnapshot, Vector2, WorldSnapshot } from '@my-game-ratata/contracts'
import { Actor, Canvas, type Engine, vec } from 'excalibur'

import { availableCartographySurveys, cartographyFlag } from '../ui/cartographyActions'

export class CartographySurveyViews {
    private readonly markers = new Map<string, Actor>()
    private graphic?: Canvas

    public constructor(private readonly engine: Engine) {}

    public sync(
        snapshot: WorldSnapshot,
        player: CharacterSnapshot | undefined,
        visible: (position: Vector2) => boolean
    ): void {
        const points = player ? availableCartographySurveys(snapshot, player) : []
        const live = new Set(points.map(({ id }) => id))
        for (const [id, marker] of this.markers) {
            if (live.has(id)) continue
            marker.kill()
            this.markers.delete(id)
        }
        for (const { id, position } of points) {
            const marker = this.markers.get(id) ?? this.create(id)
            marker.pos = vec(position.x, position.y - cartographyFlag.offset)
            marker.z = position.y + 10
            marker.graphics.isVisible = visible(position)
        }
    }

    private create(id: string): Actor {
        const { width, height } = cartographyFlag
        const marker = new Actor({ width, height, anchor: vec(0.5, 1) })
        this.graphic ??= viewpointSymbol()
        marker.graphics.use(this.graphic)
        this.engine.add(marker)
        this.markers.set(id, marker)
        return marker
    }

    public clear(): void {
        for (const marker of this.markers.values()) marker.kill()
        this.markers.clear()
    }
}

function viewpointSymbol(): Canvas {
    const theme = getComputedStyle(document.documentElement)
    const paper = theme.getPropertyValue('--ui-cartography-paper').trim()
    const ink = theme.getPropertyValue('--ui-cartography-ink').trim()
    return new Canvas({
        width: cartographyFlag.width,
        height: cartographyFlag.height,
        cache: true,
        smoothing: false,
        draw(context) {
            context.fillStyle = paper
            context.strokeStyle = ink
            context.beginPath()
            context.arc(10, 10, 9, 0, Math.PI * 2)
            context.fill()
            context.stroke()
            context.fillStyle = ink
            context.fillRect(7, 5, 1, 10)
            context.beginPath()
            context.moveTo(8, 5)
            context.lineTo(15, 7)
            context.lineTo(8, 10)
            context.fill()
            context.beginPath()
            context.moveTo(7, 18)
            context.lineTo(10, 23)
            context.lineTo(13, 18)
            context.fill()
        },
    })
}
