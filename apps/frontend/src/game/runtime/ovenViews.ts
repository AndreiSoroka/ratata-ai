import type { Vector2, WorldObjectSnapshot } from '@my-game-ratata/contracts'
import { Actor, CollisionType, type Engine, type ImageSource, vec } from 'excalibur'

import { positionFixture } from './fixturePosition'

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
            const x = bounds.x + bounds.width / 2
            const y = bounds.y + bounds.height
            if (existing) {
                positionFixture(existing.actor, x, y, y - 2)
                if (existing.working === working) continue
            }
            const actor = existing?.actor ?? createOven(x, y)
            actor.graphics.use(ovenSprite(this.images, working))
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

function createOven(x: number, y: number): Actor {
    return new Actor({
        pos: vec(x, y),
        z: y - 2,
        anchor: vec(0.5, 1),
        collisionType: CollisionType.PreventCollision,
        width: size,
        height: size,
    })
}

function ovenSprite(images: OvenImages, working: boolean) {
    return images[working ? 'working' : 'idle'].toSprite()
}
