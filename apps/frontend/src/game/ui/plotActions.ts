import {
    type CharacterSnapshot,
    type ClientMessage,
    type DoorAction,
    type DoorSnapshot,
    type PlotSnapshot,
    WORLD_OBJECT_INTERACTION_RANGE,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import { tGame } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'

import type { InteractionAction } from './nearbyInteractionActions'

export function plotMarkers(snapshot: WorldSnapshot) {
    return (snapshot.plots ?? [])
        .filter((plot) => plot.locationId === snapshot.location?.id)
        .map((plot) => ({
            key: `plot:${plot.id}`,
            id: plot.id,
            kind: 'world' as const,
            name: tGame('game.construction.marker', { name: plot.blueprint.name }),
            position: plot.marker,
        }))
}

export function nearbyPlotActions(snapshot: WorldSnapshot, player: CharacterSnapshot) {
    return plotMarkers(snapshot).flatMap(({ kind: _kind, ...target }) => {
        const { x, y } = target.position
        const range = WORLD_OBJECT_INTERACTION_RANGE
        if (Math.hypot(x - player.position.x, y - player.position.y) > range) return []
        const plot = snapshot.plots!.find(({ id }) => id === target.id)!
        return [
            {
                ...target,
                range,
                actions: [
                    {
                        id: target.key,
                        label: tGame(
                            snapshot.construction?.working === plot.id
                                ? 'game.construction.stop'
                                : plot.canWork
                                  ? 'game.construction.work'
                                  : 'game.construction.manage'
                        ),
                        command: {
                            type: 'world_interact',
                            objectId: target.key,
                        } satisfies ClientMessage,
                    },
                ],
            },
        ]
    })
}

export function markerPlot(
    snapshot: WorldSnapshot,
    command: ClientMessage
): PlotSnapshot | undefined {
    if (command.type !== 'world_interact' || command.doorAction) return
    return snapshot.plots?.find(({ id }) => command.objectId === `plot:${id}`)
}

/** Generate receipts only at dispatch so menu entries retain stable identities. */
export function withDoorReceipt(command: ClientMessage): ClientMessage {
    if (
        command.type === 'world_interact' &&
        (command.doorAction === 'copy_key' || command.doorAction === 'change_lock')
    )
        return { ...command, requestId: createRandomId() }
    return command
}

const labels = {
    close: 'game.world.closeDoor',
    knock: 'game.world.knockDoor',
    open: 'game.world.openDoor',
    lock: 'game.construction.lock',
    unlock: 'game.construction.unlock',
    claim_key: 'game.construction.claim',
    copy_key: 'game.construction.copy',
    change_lock: 'game.construction.changeLock',
} as const

export function doorActions(objectId: string, door: DoorSnapshot): InteractionAction[] {
    const actions = primaryDoorActions(door)
    if (door.lock) actions.push(...keyActions(door.lock))
    return actions.map((doorAction, index) => ({
        id: `world:${objectId}${index ? ':' + doorAction : ''}`,
        label: tGame(labels[doorAction]),
        ...(doorAction === 'change_lock' && {
            danger: true,
            hint: tGame('game.construction.applies'),
        }),
        command: { type: 'world_interact', objectId, doorAction },
    }))
}

function primaryDoorActions({ state, lock }: DoorSnapshot): DoorAction[] {
    if (state === 'closed') return lock?.hasKey ? ['open', 'lock'] : ['open']
    if (state === 'open') return ['close']
    if (lock?.inside) return ['unlock']
    return lock?.hasKey ? ['unlock', 'knock'] : ['knock']
}

function keyActions(lock: NonNullable<DoorSnapshot['lock']>): DoorAction[] {
    const actions: DoorAction[] = []
    if (lock.hasDeed && !lock.issued) actions.push('claim_key')
    if (lock.hasKey) actions.push('copy_key')
    if (lock.inside) actions.push('change_lock')
    return actions
}
