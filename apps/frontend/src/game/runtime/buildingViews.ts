import type { Vector2 } from '@my-game-ratata/contracts'
import { Actor, Canvas, Color, Engine, Font, Label, vec } from 'excalibur'

import { tGame } from '@/shared/lib/i18n'

import { containsPosition, type MapBuilding } from './mapBuildings'

interface BuildingView {
    building: MapBuilding
    roof: Actor
    entry: Label
}

export class BuildingViews {
    private views: BuildingView[] = []
    private enteredId: string | undefined

    public constructor(private readonly engine: Engine) {}

    public setBuildings(buildings: MapBuilding[]): void {
        const current = new Map(this.views.map((view) => [view.building, view]))
        this.views = buildings.map((building) => {
            const view = current.get(building)
            current.delete(building)
            return view ?? this.createView(building)
        })
        for (const view of current.values()) {
            view.roof.kill()
            view.entry.kill()
        }
        this.enteredId = undefined
    }

    public update(playerPosition: Vector2 | undefined): void {
        this.enteredId =
            playerPosition === undefined
                ? undefined
                : this.views.find((view) => containsPosition(view.building, playerPosition))
                      ?.building.id
        const entranceLabel = tGame('game.canvas.entrance')
        const exitLabel = tGame('game.canvas.exit')
        for (const view of this.views) {
            const entered = view.building.id === this.enteredId
            view.roof.graphics.isVisible = !entered
            view.entry.graphics.isVisible =
                playerPosition !== undefined &&
                Math.hypot(
                    view.building.entry.x - playerPosition.x,
                    view.building.entry.y - playerPosition.y
                ) <= 72
            const label = entered ? exitLabel : entranceLabel
            if (view.entry.text !== label) view.entry.text = label
        }
    }

    public hidesCharacter(position: Vector2): boolean {
        return this.views.some(
            (view) =>
                view.building.id !== this.enteredId && containsPosition(view.building, position)
        )
    }

    public coverStates(): { id: string; visible: boolean }[] {
        return this.views.map((view) => ({
            id: view.building.id,
            visible: view.roof.graphics.isVisible,
        }))
    }

    private createView(building: MapBuilding): BuildingView {
        const z = building.y + building.height - 1
        const roof = new Actor({
            anchor: vec(0, 0),
            pos: vec(building.x, building.y),
            width: building.width,
            height: building.height,
            z,
        })
        roof.graphics.use(
            new Canvas({
                width: building.width,
                height: building.height,
                cache: true,
                smoothing: false,
                draw: (context) => context.drawImage(building.cover, 0, 0),
            })
        )
        const entry = new Label({
            pos: vec(building.entry.x - 8, building.entry.y + 12),
            z: z + 1,
            text: tGame('game.canvas.entrance'),
            font: new Font({
                size: 5,
                color: Color.fromHex('#fff2b5'),
                family: 'system-ui, sans-serif',
            }),
        })
        entry.graphics.isVisible = false
        this.engine.add(roof)
        this.engine.add(entry)
        return { building, roof, entry }
    }
}
