import {
    type AdventureResourceNode,
    interactionApproachPoints,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { findActorPath } from './doorNavigation'
import { standingAppleTree } from './harvestLifecycle'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { resourceReachable } from './resourcePlacement'
import type { GameRoom } from './room'
import type { ScenarioLedger } from './scenarioLedger'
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

export function availableTree(node: AdventureResourceNode): node is AppleTree {
    return (
        node.bounds !== undefined &&
        standingAppleTree(node) &&
        (node.appleHarvest?.quantity ?? 0) > 0
    )
}

export function pickForagedApple(
    actor: GameCharacter,
    room: GameRoom,
    worldItemId: string,
    trip: PathState & { ledger: ScenarioLedger },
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
    const before = actor.inventory.map((item) => ({ ...item }))
    if (!pickupApple(actor, room, item.id, now)) {
        return 'missed'
    }
    trip.ledger.acquired(before, actor.inventory)
    return 'picked'
}

export function pickupApple(
    actor: GameCharacter,
    room: GameRoom,
    worldItemId: string,
    now: number
): boolean {
    const events = room.requestPickup(actor, worldItemId, now)
    room.publishEvents(events)
    return events.some(
        ({ kind, itemId }) => kind === 'item_pickup' && itemId === 'food'
    )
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

export function startWalk(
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

export function shakeForagedApple(
    actor: GameCharacter,
    nodeId: string,
    room: GameRoom,
    now: number
): string | undefined {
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
    return result.events.find((event) => event.kind === 'apple_shake')
        ?.worldItemId
}
