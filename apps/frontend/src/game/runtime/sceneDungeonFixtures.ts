import type { GameEventPayload, Vector2 } from '@my-game-ratata/contracts'
import type { Actor, Engine, ExcaliburGraphicsContext } from 'excalibur'

import type { DungeonFixtures } from './mapDungeonFixtures'

const springFrameMs = 200
const spikeFrameMs = 80
const spikeColumns = [2, 3, 4, 4, 3, 2]

interface ActiveSpikes {
    position: Vector2
    activatedAt: number
}

/** Covers the animated pixels of map fixtures without changing the map's collision or bitmap. */
export class SceneDungeonFixtures {
    private detach: (() => void) | undefined
    private locationId: string | undefined
    private serverTime = 0
    private readonly activations = new Map<string, number>()
    private readonly activeSpikes = new Map<string, ActiveSpikes>()
    private readonly reducedMotion =
        typeof matchMedia === 'function'
            ? matchMedia('(prefers-reduced-motion: reduce)')
            : undefined

    public constructor(
        private readonly engine: Pick<Engine, 'currentScene'>,
        private readonly observerPosition: () => Vector2 | undefined
    ) {}

    public setMap(actor: Actor, fixtures?: DungeonFixtures): void {
        this.dispose()
        if (!fixtures) return
        this.locationId = fixtures.locationId
        let springElapsed = 0
        const update = actor.on('postupdate', ({ elapsed }) => {
            this.serverTime += elapsed
            springElapsed = (springElapsed + elapsed) % (3 * springFrameMs)
        })
        actor.graphics.onPostDraw = (context) => {
            const back = fixtures.stairBacking
            if (back) {
                const observer = this.observerPosition()
                if (observer && observer.y < back.y + back.bitmap.height)
                    context.drawImage(back.bitmap, back.x, back.y)
            }
            this.drawSprings(context, fixtures, Math.floor(springElapsed / springFrameMs))
            this.drawSpikes(context, fixtures.atlas)
        }
        this.detach = () => {
            update.close()
            actor.graphics.onPostDraw = null
        }
    }

    public observeTime(serverTime: number): void {
        this.serverTime = Math.max(this.serverTime, serverTime)
    }

    public receive(event: GameEventPayload): void {
        const { kind, locationId, objectId, position, activatedAt } = event
        if (
            kind !== 'dungeon_spikes' ||
            locationId === undefined ||
            locationId !== this.locationId ||
            objectId === undefined ||
            position === undefined ||
            activatedAt === undefined
        )
            return
        if (activatedAt <= (this.activations.get(objectId) ?? -Infinity)) return
        this.activations.set(objectId, activatedAt)
        this.observeTime(activatedAt)
        this.activeSpikes.set(objectId, { position, activatedAt })
    }

    public dispose(): void {
        this.detach?.()
        this.detach = undefined
        this.locationId = undefined
        this.serverTime = 0
        this.activations.clear()
        this.activeSpikes.clear()
    }

    private drawSprings(
        context: ExcaliburGraphicsContext,
        { atlas, springs }: DungeonFixtures,
        frame: number
    ): void {
        if (frame === 0 || this.reducedMotion?.matches) return
        const { viewport, drawPos, x, y } = this.engine.currentScene.camera
        const offsetX = drawPos.x - x
        const offsetY = drawPos.y - y
        for (const spring of springs) {
            if (
                spring.x >= viewport.right + offsetX ||
                spring.x + 16 <= viewport.left + offsetX ||
                spring.y >= viewport.bottom + offsetY ||
                spring.y + 32 <= viewport.top + offsetY
            )
                continue
            // Only the water moves. Retain the masonry and basin from the baked frame.
            context.drawImage(
                atlas,
                67 + frame * 16,
                55,
                10,
                10,
                spring.x + 3,
                spring.y + 7,
                10,
                10
            )
        }
    }

    private drawSpikes(context: ExcaliburGraphicsContext, atlas: HTMLImageElement): void {
        for (const [id, { position, activatedAt }] of this.activeSpikes) {
            const frame = Math.floor((this.serverTime - activatedAt) / spikeFrameMs)
            const column = spikeColumns[frame]
            if (column === undefined) {
                this.activeSpikes.delete(id)
                continue
            }
            const sourceX = (this.reducedMotion?.matches ? 4 : column) * 16
            context.drawImage(atlas, sourceX, 192, 16, 16, position.x - 8, position.y - 8, 16, 16)
        }
    }
}
