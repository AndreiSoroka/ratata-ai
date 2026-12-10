import {
    doorApproachPoints,
    type DoorState,
    type Vector2,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'
import { Actor, Canvas, type Engine, vec } from 'excalibur'

import { positionFixture } from './fixturePosition'
import type { DungeonDoorArt } from './mapDungeonArt'

interface DoorView {
    actor: Actor
    state: DoorState
}

/** Door leaves sit over the authored arch and stay on the map when a roof is removed. */
export class DoorViews {
    private readonly views = new Map<string, DoorView>()
    private facadeDoorIds: ReadonlySet<string> = new Set()
    private dungeonLeaves?: { ids: ReadonlySet<string>; open: Canvas; closed: Canvas }
    private readonly leaves = {
        open: doorLeaf('open'),
        closed: doorLeaf('closed'),
        locked: doorLeaf('locked'),
    }

    public constructor(private readonly engine: Engine) {}

    public setMap(facadeDoorIds: ReadonlySet<string>, dungeonArt?: DungeonDoorArt): void {
        this.clear()
        this.facadeDoorIds = facadeDoorIds
        this.dungeonLeaves = dungeonArt && {
            ids: dungeonArt.ids,
            open: dungeonLeaf(dungeonArt.open),
            closed: dungeonLeaf(dungeonArt.closed),
        }
    }

    public update(
        objects: readonly WorldObjectSnapshot[],
        visible: (point: Vector2) => boolean
    ): void {
        const active = new Set<string>()
        for (const object of objects) {
            if (object.kind !== 'door' || !object.door || this.facadeDoorIds.has(object.id))
                continue
            this.updateDoor(object, object.door.state, visible)
            active.add(object.id)
        }
        for (const [id, view] of this.views) {
            if (active.has(id)) continue
            view.actor.kill()
            this.views.delete(id)
        }
    }

    public clear(): void {
        for (const view of this.views.values()) view.actor.kill()
        this.views.clear()
    }

    private updateDoor(
        object: WorldObjectSnapshot,
        snapshotState: DoorState,
        visible: (point: Vector2) => boolean
    ): void {
        const { bounds, id } = object
        const dungeon = this.dungeonLeaves?.ids.has(id) ? this.dungeonLeaves : undefined
        // Dungeon lighting masks unseen doors independently of interaction reach.
        const state =
            dungeon || doorApproachPoints(bounds, snapshotState, object.door?.plot).some(visible)
                ? snapshotState
                : 'closed'
        const graphic = dungeon ? dungeon[state === 'open' ? 'open' : 'closed'] : this.leaves[state]
        const view = this.views.get(id) ?? this.create(object, state, graphic, Boolean(dungeon))
        if (object.door?.plot)
            positionFixture(view.actor, bounds.x, bounds.y, bounds.y + bounds.height)
        if (view.state !== state) {
            view.actor.graphics.use(graphic)
            view.state = state
        }
    }

    private create(
        { id, bounds }: WorldObjectSnapshot,
        state: DoorState,
        graphic: Canvas,
        dungeon: boolean
    ): DoorView {
        const baseY = bounds.y + bounds.height
        const height = dungeon ? graphic.height : bounds.height
        const actor = new Actor({
            pos: vec(bounds.x, baseY - height),
            z: baseY,
            anchor: vec(0, 0),
            width: bounds.width,
            height,
            scale: dungeon ? vec(1, 1) : vec(bounds.width / 16, bounds.height / 16),
        })
        actor.graphics.use(graphic)
        this.engine.add(actor)
        const view = { actor, state }
        this.views.set(id, view)
        return view
    }
}

function dungeonLeaf(bitmap: HTMLCanvasElement): Canvas {
    return new Canvas({
        width: bitmap.width,
        height: bitmap.height,
        cache: true,
        smoothing: false,
        draw: (ctx) => ctx.drawImage(bitmap, 0, 0),
    })
}

function doorLeaf(state: DoorState): Canvas {
    return new Canvas({
        width: 16,
        height: 16,
        cache: true,
        smoothing: false,
        draw: (ctx) => {
            const width = state === 'open' ? 4 : 12
            ctx.fillStyle = '#291c16'
            ctx.fillRect(2, 2, width, 13)
            ctx.fillStyle = '#72472d'
            ctx.fillRect(3, 3, width - 2, 11)
            ctx.fillStyle = '#a06d49'
            ctx.fillRect(3, 3, 1, 10)
            if (state === 'open') return
            ctx.fillStyle = '#543322'
            ctx.fillRect(6, 3, 1, 11)
            ctx.fillRect(9, 3, 1, 11)
            ctx.fillRect(3, 5, 10, 1)
            ctx.fillRect(3, 12, 10, 1)
            ctx.fillStyle = '#d2a166'
            ctx.fillRect(11, 8, 2, 2)
            if (state === 'locked') {
                ctx.fillStyle = '#b5a08a'
                ctx.fillRect(6, 8, 3, 3)
                ctx.fillStyle = '#291c16'
                ctx.fillRect(7, 9, 1, 2)
            }
        },
    })
}
