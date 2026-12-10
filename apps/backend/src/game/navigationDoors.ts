import type { DoorState } from '@my-game-ratata/contracts'

import type { MapGrid, TileCoordinate } from './navigation'
import { cellsInBounds } from './navigationVisibility'
import type { PlotLock } from './plotItems'
import type { AuthoredDoor } from './worldObjectData'

export interface NavigationDoor extends AuthoredDoor {
    state: DoorState
    hasOpened: boolean
    plot?: true
    lock?: PlotLock
    cells: readonly number[]
}

export class NavigationDoors {
    private readonly byId = new Map<string, NavigationDoor>()
    private readonly byCell = new Map<number, NavigationDoor>()
    private readonly closed = new Set<number>()
    private readonly locked = new Set<number>()

    public setPlotLock(id: string, lock?: PlotLock): void {
        const door = this.byId.get(id)
        if (door?.plot !== true) {
            throw new Error('A plot lock requires a constructed door')
        }
        if (lock === undefined) {
            if (door.state === 'locked') {
                this.set(id, 'closed')
            }
            delete door.lock
        } else {
            door.lock = lock
        }
    }

    public unregister(id: string): void {
        const door = this.byId.get(id)
        if (door?.plot !== true) {
            return
        }
        this.byId.delete(id)
        for (const cell of door.cells) {
            this.byCell.delete(cell)
            this.closed.delete(cell)
            this.locked.delete(cell)
        }
    }

    public constructor(private readonly grid: MapGrid) {
        for (const door of grid.doors ?? []) {
            this.register(door)
        }
    }

    public get(id: string): Readonly<NavigationDoor> | undefined {
        return this.byId.get(id)
    }

    public at(tile: TileCoordinate): Readonly<NavigationDoor> | undefined {
        const cell = this.cell(tile)
        return cell === undefined ? undefined : this.byCell.get(cell)
    }

    public set(id: string, state: DoorState): boolean {
        const door = this.byId.get(id)
        if (
            door === undefined ||
            ((door.state === 'locked' || state === 'locked') &&
                door.lock === undefined) ||
            door.state === state
        ) {
            return false
        }
        door.state = state
        if (state === 'open') {
            door.hasOpened = true
        }
        for (const cell of door.cells) {
            if (state === 'locked') {
                this.locked.add(cell)
            } else {
                this.locked.delete(cell)
            }
            if (state !== 'open') {
                this.closed.add(cell)
            } else {
                this.closed.delete(cell)
            }
        }
        return true
    }

    public withCollision(solid: boolean[], throughUnlocked = false): boolean[] {
        const blocked = throughUnlocked ? this.locked : this.closed
        if (blocked.size === 0) {
            return solid
        }
        const combined = solid.slice()
        for (const cell of blocked) {
            combined[cell] = true
        }
        return combined
    }

    private doorCells(door: AuthoredDoor) {
        const { bounds } = door
        const { tileWidth, tileHeight } = this.grid
        const x = bounds.x / tileWidth
        const y = bounds.y / tileHeight
        const columns = bounds.width / tileWidth
        const locked = door.initialState === 'locked'
        if (
            (columns !== 1 && (columns !== 2 || locked)) ||
            bounds.height !== tileHeight ||
            !Number.isInteger(x) ||
            !Number.isInteger(y) ||
            this.byId.has(door.id)
        ) {
            throw new Error(`Invalid authored door ${door.id}`)
        }
        const cells = cellsInBounds(this.grid, bounds)
        if (
            cells.length !== columns ||
            cells.some(
                (cell) =>
                    this.byCell.has(cell) || locked !== this.grid.solid[cell]
            )
        ) {
            throw new Error(`Invalid authored door ${door.id}`)
        }
        return cells
    }

    public register(door: AuthoredDoor, plot = false): void {
        const cells = this.doorCells(door)
        const entry: NavigationDoor = {
            ...door,
            ...(plot ? { plot: true } : {}),
            state: door.initialState,
            hasOpened: door.initialState === 'open',
            cells,
        }
        this.byId.set(door.id, entry)
        for (const cell of cells) {
            this.byCell.set(cell, entry)
            if (entry.state === 'closed') {
                this.closed.add(cell)
            }
        }
    }

    private cell({ x, y }: TileCoordinate): number | undefined {
        return x < 0 || x >= this.grid.width || y < 0 || y >= this.grid.height
            ? undefined
            : y * this.grid.width + x
    }
}
