import {
    type AdventureResourceNode,
    interactionApproachPoints,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { findActorPath } from './doorNavigation'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { resourceReachable } from './resourcePlacement'
import type { GameRoom } from './room'
import { pickupRadius } from './worldPickup'

const blockedMs = 3000
export interface Walk {
    path: Vector2[]
    position: Vector2
    advancedAt: number
}

interface PathState {
    walk?: Walk
}

export type AppleTree = AdventureResourceNode & {
    bounds: NonNullable<AdventureResourceNode['bounds']>
}

export function pickForagedApple(
    actor: GameCharacter,
    room: GameRoom,
    worldItemId: string,
    trip: PathState,
    now: number
): 'picked' | 'walking' | 'missed' {
    const item = room
        .scenarioEnvironment(actor, true)
        .items.find(({ id }) => id === worldItemId)
    if (item?.itemId !== 'food') {
        return 'missed'
    }
    const navigation = room.navigationFor(actor)
    if (
        distance(actor.position, item.position) > pickupRadius ||
        !navigation.hasLineOfSight(actor.position, item.position)
    ) {
        return walkTo(actor, item.position, navigation, trip, now)
            ? 'walking'
            : 'missed'
    }
    const events = room.requestPickup(actor, item.id, now)
    room.publishEvents(events)
    return events.some(({ kind }) => kind === 'item_pickup')
        ? 'picked'
        : 'missed'
}

export function stopWalk(actor: GameCharacter, trip: PathState): void {
    if (actor.path === trip.walk?.path) {
        actor.clearPath()
    }
    delete trip.walk
}

export function keepWalking(
    actor: GameCharacter,
    walk: Walk | undefined,
    now: number
): boolean {
    if (actor.path !== walk?.path || !actor.hasPath()) {
        return false
    }
    if (distance(actor.position, walk.position) >= 1) {
        walk.advancedAt = now
        walk.position = { ...actor.position }
    }
    return now - walk.advancedAt < blockedMs
}

function startWalk(
    actor: GameCharacter,
    path: Vector2[],
    trip: PathState,
    now: number
): boolean {
    if (path.length === 0) {
        return false
    }
    actor.setPath(path)
    if (actor.path !== path) {
        return false
    }
    trip.walk = { path, position: { ...actor.position }, advancedAt: now }
    return true
}

export function walkTo(
    actor: GameCharacter,
    point: Vector2,
    navigation: NavigationService,
    trip: PathState,
    now: number
): boolean {
    if (keepWalking(actor, trip.walk, now)) {
        return true
    }
    if (actor.path === trip.walk?.path && actor.hasPath()) {
        return false
    }
    return startWalk(actor, findActorPath(navigation, actor, point), trip, now)
}

export function walkToTree(
    actor: GameCharacter,
    tree: AppleTree,
    navigation: NavigationService,
    trip: PathState,
    now: number
): boolean {
    return interactionApproachPoints(actor.position, [tree.bounds], 12).some(
        (point) =>
            !navigation.isSolidTile(navigation.worldToTile(point)) &&
            resourceReachable({ position: point }, tree.bounds, navigation) &&
            startWalk(actor, findActorPath(navigation, actor, point), trip, now)
    )
}

export interface AppleDrop {
    worldItemId: string
    itemInstanceId: string
}

export function shakeForCity(
    actor: GameCharacter,
    nodeId: string,
    room: GameRoom,
    now: number
): AppleDrop | undefined {
    const result = room.requestAdventure(
        actor,
        {
            type: 'gather',
            operation: 'shake_apple_tree',
            nodeId,
        },
        now
    )
    room.publishEvents(result.events)
    const apple = result.events.find((event) => event.kind === 'apple_shake')
    if (
        apple?.worldItemId === undefined ||
        apple.itemInstanceId === undefined
    ) {
        return undefined
    }
    return {
        worldItemId: apple.worldItemId,
        itemInstanceId: apple.itemInstanceId,
    }
}
