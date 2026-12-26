import type {
    DoorAction,
    DoorSnapshot,
    WorldObjectSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { containsBuildingPoint } from './mapBuildings'
import type { NavigationService } from './navigation'
import type { NavigationDoor } from './navigationDoors'
import { hasDeed, hasKey, issueKey, type PlotLock } from './plotItems'
import { canPerformSkillAction } from './skillProgression'
import type { WorldObjectDefinition } from './worldObjectData'

type Door = Readonly<NavigationDoor>

function inside(actor: GameCharacter, door: Door, lock: PlotLock) {
    return (
        actor.locationId === door.locationId &&
        containsBuildingPoint(lock.interior, actor.position)
    )
}

export function snapshotDoor(
    object: Pick<WorldObjectDefinition, 'id' | 'doorState'>,
    navigation?: NavigationService,
    actor?: GameCharacter
): Pick<WorldObjectSnapshot, 'door'> {
    if (object.doorState === undefined) {
        return {}
    }
    const door = navigation?.door(object.id)
    const result: DoorSnapshot = { state: door?.state ?? object.doorState }
    if (door?.plot === true) {
        result.plot = true
        if (door.lock !== undefined) {
            const lock = door.lock
            result.lock = {
                plotId: lock.plotId,
                issued: lock.lockId !== undefined,
                hasKey: actor !== undefined && hasKey(actor, lock),
                hasDeed: actor !== undefined && hasDeed(actor, lock.plotId),
                inside: actor !== undefined && inside(actor, door, lock),
            }
        }
    }
    return { door: result }
}

const receipts = new WeakMap<GameCharacter, Set<string>>()

export function usePlotLock(
    actor: GameCharacter,
    navigation: NavigationService,
    door: Door,
    action: Exclude<DoorAction, 'open' | 'close' | 'knock'>,
    now: number,
    requestId?: string
) {
    const lock = door.lock
    if (lock === undefined || !canPerformSkillAction(actor, now)) {
        return 'world.doorUnavailable'
    }
    const interior = inside(actor, door, lock)
    if (action === 'lock' || action === 'unlock') {
        if (!hasKey(actor, lock) && !(interior && action === 'unlock')) {
            return 'world.keyRequired'
        }
        const expected = action === 'lock' ? 'closed' : 'locked'
        if (door.state !== expected) {
            return 'world.doorUnavailable'
        }
        navigation.setDoorState(
            door.id,
            action === 'lock' ? 'locked' : 'closed'
        )
        return undefined
    }
    return createKey(actor, lock, action, interior, requestId)
}

function createKey(
    actor: GameCharacter,
    lock: PlotLock,
    action: Parameters<typeof issueKey>[2],
    interior: boolean,
    requestId?: string
) {
    if (action !== 'claim_key') {
        const used = receipts.get(actor) ?? new Set<string>()
        if (requestId === undefined || used.has(requestId)) {
            return 'world.doorUnavailable'
        }
        used.add(requestId)
        receipts.set(actor, used)
    }
    return issueKey(actor, lock, action, interior)
}
