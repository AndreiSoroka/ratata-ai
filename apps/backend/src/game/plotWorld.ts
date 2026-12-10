import {
    authoredMessage,
    isStorageKind,
    plotCatalog,
    type PlotPiece,
    type PlotSnapshot,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { chestHasLoot, type WorldChest } from './chestInteraction'
import type { NavigationService } from './navigation'
import {
    plotBounds,
    plotBuilding,
    plotInterior,
    PlotTerrain,
} from './plotTerrain'
import type { WorldLocations } from './worldLocations'
import { worldObjectCenter } from './worldObjectGeometry'

function pieceId(plot: PlotSnapshot, piece: PlotPiece) {
    return plot.id + ':' + piece.id
}

function entranceId(plot: PlotSnapshot) {
    const entrance = plot.built.find((p) => p.kind === 'entrance')
    return entrance === undefined ? undefined : pieceId(plot, entrance)
}

function canRemoveLock(navigation: NavigationService, plot: PlotSnapshot) {
    // A deed must never bypass the inside-only lock change by rebuilding it.
    const door = navigation.door(entranceId(plot) ?? '')
    return door?.state !== 'locked' && door?.lock?.lockId === undefined
}

const labels = {
    door: 'world.door',
    sign: 'world.plotSign',
    oven: 'world.plotOven',
    furnace: 'world.furnace',
} as const

/** Installed pieces join the normal location services. They never regenerate loot. */
export class PlotWorld {
    private readonly terrain = new Map<string, PlotTerrain>()
    private readonly chests = new Map<string, WorldChest>()

    public constructor(
        private readonly world: WorldLocations,
        private readonly adventure: AdventureService
    ) {}

    private ground(plot: PlotSnapshot): PlotTerrain {
        let layer = this.terrain.get(plot.locationId)
        if (layer === undefined) {
            layer = new PlotTerrain(this.world.get(plot.locationId).navigation)
            this.terrain.set(plot.locationId, layer)
        }
        return layer
    }

    public reserve(plot: PlotSnapshot): void {
        this.ground(plot).reserve(plot)
    }

    public release(plot: PlotSnapshot): void {
        this.ground(plot).release(plot)
    }

    public canRemove(plot: PlotSnapshot, piece: PlotPiece): boolean {
        const id = pieceId(plot, piece)
        const { navigation } = this.world.get(plot.locationId)
        switch (piece.kind) {
            case 'farm':
                return this.adventure.plotEnvironment.farms.canRemoveBed(id)
            case 'oven':
                return this.adventure.oven.isAvailable(id)
            case 'furnace':
                return this.adventure.furnace.snapshot(id).status === 'idle'
            case 'entrance':
                return navigation.door(id)?.lock === undefined
            case 'lock':
                return canRemoveLock(navigation, plot)
            default: {
                const chest = this.chests.get(id)
                return chest === undefined || !chestHasLoot(chest)
            }
        }
    }

    public canMove(
        plot: PlotSnapshot,
        before: PlotPiece,
        after: PlotPiece
    ): boolean {
        return (
            before.kind === after.kind &&
            before.id === after.id &&
            (this.chests.has(pieceId(plot, before)) ||
                this.canRemove(plot, before))
        )
    }

    public move(plot: PlotSnapshot, before: PlotPiece, after: PlotPiece): void {
        this.moveAll(plot, [{ before, after }])
    }

    /** Vacate all old footprints before applying swaps, including closed doors. */
    public moveAll(
        plot: PlotSnapshot,
        moves: ReadonlyArray<{ before: PlotPiece; after: PlotPiece }>
    ): void {
        if (
            !moves.every(({ before, after }) =>
                this.canMove(plot, before, after)
            )
        ) {
            throw new Error(
                'Cannot relocate an occupied workstation or change a fixture identity'
            )
        }
        const { inventory, navigation } = this.world.get(plot.locationId)
        for (const { before } of moves) {
            const id = pieceId(plot, before)
            if (this.chests.has(id)) {
                inventory.containers.invalidate(id)
                this.ground(plot).change(plot, before, false)
            } else {
                this.remove(plot, before)
            }
        }
        for (const { after } of moves) {
            const chest = this.chests.get(pieceId(plot, after))
            if (chest === undefined) {
                this.install(plot, after)
            } else {
                const bounds = plotBounds(navigation, plot, after)
                chest.bounds = bounds
                chest.position = worldObjectCenter(bounds)
                this.ground(plot).change(plot, after, true)
                this.installInteraction(
                    plot,
                    after,
                    chest.id,
                    navigation,
                    bounds
                )
            }
        }
    }

    public remove(plot: PlotSnapshot, piece: PlotPiece): void {
        if (!this.canRemove(plot, piece)) {
            throw new Error('Cannot discard an active or occupied fixture')
        }
        const id = pieceId(plot, piece)
        const { inventory, navigation } = this.world.get(plot.locationId)
        const { objects, farms } = this.adventure.plotEnvironment
        this.ground(plot).change(plot, piece, false)
        objects.constructed.delete(id)
        if (this.chests.delete(id)) {
            inventory.containers.removeEmpty(id)
        }
        switch (piece.kind) {
            case 'farm':
                farms.removeBed(id)
                break
            case 'oven':
                this.adventure.oven.removeIdleOven(id)
                break
            case 'door':
            case 'entrance':
                navigation.doors.unregister(id)
                navigation.refreshDoorCollision()
                break
            case 'lock':
                navigation.doors.setPlotLock(entranceId(plot) ?? '')
                navigation.refreshDoorCollision()
                break
            case 'roof':
                navigation.grid.buildings = (
                    navigation.grid.buildings ?? []
                ).filter((b) => b.id !== plot.id)
                break
        }
    }

    public install(plot: PlotSnapshot, piece: PlotPiece): void {
        const { kind } = piece
        const id = pieceId(plot, piece)
        const { inventory, navigation } = this.world.get(plot.locationId)
        const bounds = plotBounds(navigation, plot, piece)
        const position = worldObjectCenter(bounds)
        this.ground(plot).change(plot, piece, true)
        if (kind === 'chest' || isStorageKind(kind)) {
            const chest: WorldChest = {
                kind,
                id,
                position,
                bounds,
                contents: [],
                opened: false,
            }
            this.chests.set(id, chest)
            inventory.containers.register(chest)
            this.installInteraction(plot, piece, id, navigation, bounds)
        } else if (kind === 'farm') {
            this.adventure.plotEnvironment.farms.registerBed({
                id,
                position,
                locationId: plot.locationId,
                crop: 'wheat',
                name: plot.blueprint.name,
            })
        } else if (kind === 'roof') {
            navigation.grid.buildings = [
                ...(navigation.grid.buildings ?? []),
                plotBuilding(navigation, plot),
            ]
        } else if (kind === 'lock') {
            navigation.doors.setPlotLock(entranceId(plot) ?? '', {
                plotId: plot.id,
                interior: plotInterior(navigation, plot),
            })
        } else {
            this.installInteraction(plot, piece, id, navigation, bounds)
        }
    }

    private installInteraction(
        plot: PlotSnapshot,
        piece: PlotPiece,
        id: string,
        navigation: NavigationService,
        bounds: WorldObjectBounds
    ): void {
        const kind = piece.kind === 'entrance' ? 'door' : piece.kind
        if (
            kind !== 'door' &&
            kind !== 'sign' &&
            kind !== 'oven' &&
            kind !== 'furnace' &&
            !isStorageKind(kind)
        ) {
            return
        }
        const { locationId } = plot
        this.adventure.plotEnvironment.objects.constructed.set(id, {
            id,
            locationId,
            kind,
            bounds,
            name: plotCatalog[kind].name,
            ...(isStorageKind(kind)
                ? {}
                : { nameMessage: authoredMessage(labels[kind]) }),
            text: piece.text ?? '',
            ...(kind === 'door' ? { doorState: 'closed' } : {}),
        })
        if (kind === 'door') {
            navigation.doors.register(
                { id, locationId, bounds, initialState: 'closed' },
                true
            )
            navigation.refreshDoorCollision()
        }
    }
}
