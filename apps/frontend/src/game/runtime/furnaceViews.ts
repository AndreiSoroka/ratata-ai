import type { Vector2, WorldObjectSnapshot } from '@my-game-ratata/contracts'
import { Actor, Canvas, type Engine, vec } from 'excalibur'

import { drawFurnace } from './drawFurnace'
import { positionFixture } from './fixturePosition'

type FurnaceStatus = NonNullable<WorldObjectSnapshot['furnace']>['status']
const furnaceGraphicSize = 32

export class FurnaceViews {
    private readonly actors = new Map<string, { actor: Actor; status: FurnaceStatus }>()
    private readonly graphics = {
        idle: furnaceGraphic('idle'),
        working: furnaceGraphic('working'),
        ready: furnaceGraphic('ready'),
    }

    public constructor(private readonly engine: Engine) {}

    public update(objects: readonly WorldObjectSnapshot[]): void {
        const visible = new Set<string>()
        for (const object of objects) {
            if (!object.furnace) continue
            const { id, bounds, furnace } = object
            visible.add(id)
            const existing = this.actors.get(id)
            const y = bounds.y + bounds.height - furnaceGraphicSize
            positionFixture(existing?.actor, bounds.x, y, bounds.y + bounds.height - 2)
            if (existing?.status === furnace.status) continue
            const actor =
                existing?.actor ??
                new Actor({
                    pos: vec(bounds.x, y),
                    z: bounds.y + bounds.height - 2,
                    anchor: vec(0, 0),
                    width: furnaceGraphicSize,
                    height: furnaceGraphicSize,
                })
            actor.graphics.use(this.graphics[furnace.status])
            if (!existing) this.engine.add(actor)
            this.actors.set(id, { actor, status: furnace.status })
        }
        for (const [id, { actor }] of this.actors) {
            if (visible.has(id)) continue
            actor.kill()
            this.actors.delete(id)
        }
    }

    public nameAnchor(id: string): Vector2 | undefined {
        const actor = this.actors.get(id)?.actor
        if (actor) return { x: actor.pos.x + furnaceGraphicSize / 2, y: actor.pos.y }
    }

    public clear(): void {
        for (const { actor } of this.actors.values()) actor.kill()
        this.actors.clear()
    }
}

function furnaceGraphic(status: FurnaceStatus): Canvas {
    return new Canvas({
        width: furnaceGraphicSize,
        height: furnaceGraphicSize,
        cache: true,
        smoothing: false,
        draw(ctx) {
            drawFurnace(ctx, status)
        },
    })
}
