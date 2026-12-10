import { randomUUID } from 'node:crypto'

import type { DoorAction, WorldObjectBounds } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    addInventoryItem,
    craftInventoryItems,
    createItemInstance,
    removeInventoryItem,
} from './inventory'
import {
    availableInventoryQuantity,
    availableItemQuantity,
} from './rewardReservations'

export interface PlotLock {
    plotId: string
    interior: WorldObjectBounds
    lockId?: string
}

export function giveDeed(actor: GameCharacter, plotId: string): boolean {
    return addInventoryItem(actor.inventory, {
        ...createItemInstance('plot_deed'),
        plotId,
    })
}

function deed(actor: GameCharacter, plotId: string) {
    return actor.inventory.find(
        (item) =>
            item.itemId === 'plot_deed' &&
            item.plotId === plotId &&
            availableInventoryQuantity(actor.inventory, item.instanceId) > 0
    )
}

export function hasDeed(actor: GameCharacter, plotId: string): boolean {
    return deed(actor, plotId) !== undefined
}

export function voidDeed(actor: GameCharacter, plotId: string): void {
    const item = deed(actor, plotId)
    if (item !== undefined) {
        removeInventoryItem(actor.inventory, item.instanceId)
    }
}

export function hasKey(actor: GameCharacter, lock: PlotLock): boolean {
    return (
        lock.lockId !== undefined &&
        actor.inventory.some(
            (item) =>
                item.itemId === 'door_key' &&
                item.plotId === lock.plotId &&
                item.lockId === lock.lockId
        )
    )
}

type KeyAction = Extract<DoorAction, 'claim_key' | 'copy_key' | 'change_lock'>
export function issueKey(
    actor: GameCharacter,
    lock: PlotLock,
    action: KeyAction,
    inside: boolean
) {
    if (action === 'claim_key') {
        if (lock.lockId !== undefined) {
            return 'world.doorUnavailable'
        }
        if (!hasDeed(actor, lock.plotId)) {
            return 'world.deedRequired'
        }
    }
    if (action === 'change_lock' && !inside) {
        return 'world.insideRequired'
    }
    if (action === 'copy_key' && !hasKey(actor, lock)) {
        return 'world.keyRequired'
    }
    return craftKey(actor, lock, action)
}

function craftKey(actor: GameCharacter, lock: PlotLock, action: KeyAction) {
    const cost = action === 'claim_key' ? 0 : 1
    if (cost > availableItemQuantity(actor.inventory, 'scrap')) {
        return 'world.ironRequired'
    }
    const lockId =
        action === 'copy_key' ? (lock.lockId ?? randomUUID()) : randomUUID()
    const output = {
        ...createItemInstance('door_key'),
        plotId: lock.plotId,
        lockId,
    }
    if (!craftInventoryItems(actor.inventory, { scrap: cost }, [output])) {
        return 'notice.noCraftingSpace'
    }
    lock.lockId = lockId
    return undefined
}
