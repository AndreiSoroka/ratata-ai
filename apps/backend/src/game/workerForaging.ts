import type { GameCharacter } from './character'
import { distance } from './math'
import type { GameRoom } from './room'
import { executeWorkerAdventure } from './workerCommands'
import { pickupRadius } from './worldPickup'

export function pickUpWorkerMaterial(
    actor: GameCharacter,
    room: GameRoom,
    material: 'brushwood' | 'iron_ore' | 'food',
    now: number
): void {
    const navigation = room.navigationFor(actor)
    const nearby = room
        .scenarioEnvironment(actor, material !== 'brushwood')
        .items.filter(
            (item) =>
                item.itemId === material &&
                distance(actor.position, item.position) <= pickupRadius &&
                navigation.hasLineOfSight(actor.position, item.position)
        )
        .sort(
            (a, b) =>
                distance(actor.position, a.position) -
                distance(actor.position, b.position)
        )
    for (const item of nearby) {
        const events = room.requestPickup(actor, item.id, now)
        room.publishEvents(events)
        if (events.some((event) => event.kind === 'item_pickup')) {
            return
        }
    }
}

/** Use a naturally reachable branch source while already working at the grove. */
export function gatherWorkerBrushwood(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    const service = room.adventureForWorkers()
    const navigation = room.navigationFor(actor)
    const node = service
        .resourceSnapshot(actor.locationId)
        .filter(
            (source) =>
                source.kind === 'brushwood' &&
                (source.source === 'bush' || source.source === 'branches') &&
                source.remaining > 0
        )
        .sort(
            (a, b) =>
                distance(actor.position, a.position) -
                distance(actor.position, b.position)
        )
        .find(
            (source) =>
                service.inspectGather(
                    actor,
                    source.id,
                    'harvest',
                    now,
                    navigation
                ).status === 'ready'
        )
    return (
        node !== undefined &&
        executeWorkerAdventure(
            actor,
            room,
            { type: 'gather', nodeId: node.id },
            now
        ).accepted
    )
}
