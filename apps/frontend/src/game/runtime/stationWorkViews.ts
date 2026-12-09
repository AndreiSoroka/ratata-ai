import {
    COOKING_RECIPES,
    FURNACE_DURATION_MS,
    type ItemId,
    type Vector2,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'
import { Actor, type Engine, type ImageSource, vec } from 'excalibur'

import { dungeonDarknessDepth } from './sceneDungeonLighting'
import { WorkBadgeGraphics, workBadgeHeight, workProgress } from './workBadgeGraphics'

const artGap = 2

export class StationWorkViews {
    private readonly actors = new Map<string, Actor>()
    private readonly graphics: WorkBadgeGraphics

    public constructor(
        private readonly engine: Engine,
        itemImages: ReadonlyMap<ItemId, ImageSource>
    ) {
        this.graphics = new WorkBadgeGraphics(itemImages)
    }

    public update(
        objects: readonly WorldObjectSnapshot[],
        serverTime: number,
        nameAnchor: (id: string) => Vector2 | undefined,
        visible: (point: Vector2) => boolean
    ): void {
        const active = new Set<string>()
        for (const object of objects) {
            const work = stationWork(object)
            if (!work || !visible(object.position)) continue
            const anchor = nameAnchor(object.id)
            if (!anchor) continue
            active.add(object.id)
            let actor = this.actors.get(object.id)
            if (!actor) {
                actor = new Actor({ anchor: vec(0.5, 1), z: dungeonDarknessDepth - 2 })
                this.engine.add(actor)
                this.actors.set(object.id, actor)
            }
            actor.pos = vec(anchor.x, anchor.y - artGap)
            const progress = workProgress(work.startedAt, work.readyAt, serverTime)
            const graphic = this.graphics.get({ itemId: work.itemId }, progress)
            if (actor.graphics.current !== graphic) actor.graphics.use(graphic)
        }
        for (const [id, actor] of this.actors) {
            if (active.has(id)) continue
            actor.kill()
            this.actors.delete(id)
        }
    }

    public nameAnchor(id: string, anchor: Vector2): Vector2 {
        return this.actors.has(id)
            ? { x: anchor.x, y: anchor.y - workBadgeHeight - artGap }
            : anchor
    }

    public clear(): void {
        for (const actor of this.actors.values()) actor.kill()
        this.actors.clear()
    }
}

function stationWork(
    object: WorldObjectSnapshot
): { itemId: ItemId; startedAt: number; readyAt: number } | undefined {
    const { oven, furnace } = object
    if (oven?.status === 'working') {
        return {
            itemId: COOKING_RECIPES[oven.recipeId].output,
            startedAt: oven.startedAt,
            readyAt: oven.readyAt,
        }
    }
    if (furnace?.status === 'working') {
        return {
            itemId: 'scrap',
            startedAt: furnace.readyAt - FURNACE_DURATION_MS,
            readyAt: furnace.readyAt,
        }
    }
    return undefined
}
