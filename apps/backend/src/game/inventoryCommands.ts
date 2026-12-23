import {
    equipmentSlotIds,
    type InventoryActionKind,
} from '@my-game-ratata/contracts'

import type { ParseResult } from './messages'

export function parseInventoryAction(
    record: Record<string, unknown>
): ParseResult {
    const action = parseInventoryActionKind(record['action'])
    const slot = equipmentSlotIds.find(
        (candidate) => candidate === record['slot']
    )
    if (
        record['slot'] !== undefined &&
        (slot === undefined || action !== 'equip')
    ) {
        return { error: 'inventory_action.slot is invalid' }
    }
    const itemInstanceId = record['itemInstanceId']

    if (action === undefined) {
        return { error: 'inventory_action.action is invalid' }
    }

    if (typeof itemInstanceId !== 'string' || itemInstanceId.length === 0) {
        return { error: 'inventory_action.itemInstanceId is required' }
    }

    return {
        message: {
            action,
            itemInstanceId,
            ...(slot !== undefined ? { slot } : {}),
            type: 'inventory_action',
        },
    }
}

export function parseEquipmentAction(
    record: Record<string, unknown>
): ParseResult {
    if (record['action'] !== 'unequip') {
        return { error: 'equipment_action.action is invalid' }
    }
    const slot = equipmentSlotIds.find(
        (candidate) => candidate === record['slot']
    )
    if (slot === undefined) {
        return { error: 'equipment_action.slot is invalid' }
    }

    return { message: { action: 'unequip', slot, type: 'equipment_action' } }
}

function parseInventoryActionKind(
    input: unknown
): InventoryActionKind | undefined {
    if (
        input === 'discard' ||
        input === 'drop' ||
        input === 'eat' ||
        input === 'equip' ||
        input === 'select_ammo' ||
        input === 'stash'
    ) {
        return input
    }

    return undefined
}
