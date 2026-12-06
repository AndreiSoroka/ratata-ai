import type { Vector2, WorldObjectSnapshot } from '@my-game-ratata/contracts'
import { Actor, CollisionType, type Engine, type ImageSource, vec } from 'excalibur'

export type OvenImages = Record<'idle' | 'working', ImageSource>

const size = 32

export class OvenViews {
    private readonly actors = new Map<string, { actor: Actor; working: boolean }>()

    public constructor(
        private readonly engine: Engine,
        private readonly images: OvenImages
    ) {}

    public update(
        objects: readonly WorldObjectSnapshot[],
        visible: (position: Vector2) => boolean
    ): void {
        const shown = new Set<string>()
        for (const { id, bounds, oven, position } of objects) {
            if (!oven || !visible(position)) continue
            shown.add(id)
            const working = oven.status === 'working'
            const existing = this.actors.get(id)
            if (existing?.working === working) continue
            const actor =
                existing?.actor ??
                new Actor({
                    pos: vec(bounds.x + bounds.width / 2, bounds.y + bounds.height),
                    z: bounds.y + bounds.height - 2,
                    anchor: vec(0.5, 1),
                    collisionType: CollisionType.PreventCollision,
                    width: size,
                    height: size,
                })
            actor.graphics.use(this.images[working ? 'working' : 'idle'].toSprite())
            if (!existing) this.engine.add(actor)
            this.actors.set(id, { actor, working })
        }
        for (const [id, { actor }] of this.actors) {
            if (shown.has(id)) continue
            actor.kill()
            this.actors.delete(id)
        }
    }

    public nameAnchor(id: string): Vector2 | undefined {
        const actor = this.actors.get(id)?.actor
        return actor && { x: actor.pos.x, y: actor.pos.y - size }
    }

    public clear(): void {
        for (const { actor } of this.actors.values()) actor.kill()
        this.actors.clear()
    }
}
