import {
    canAcceptInventoryItem,
    interactionApproachPoints,
    type Vector2,
    type WorldItemSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { insideTravelEdges } from './characterSpacing'
import { type AppleTree, availableTree } from './cityForagingRoute'
import { findActorPath } from './doorNavigation'
import { isFreshFood } from './foodRecovery'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { resourceReachable } from './resourcePlacement'
import { availableInventoryQuantity } from './rewardReservations'
import type { GameRoom } from './room'
import { travelFoodRules as rules } from './travelFoodRules'
import { outsideUnchosenPassages } from './worldPassages'
import { pickupRadius } from './worldPickup'

export interface AppleTarget {
    kind: 'tree' | 'item'
    id: string
}

export function travelAppleCount(
    actor: GameCharacter,
    realNow: number
): number {
    let count = 0
    for (const item of actor.inventory) {
        if (item.itemId === 'food' && isFreshFood(item, realNow)) {
            count += availableInventoryQuantity(
                actor.inventory,
                item.instanceId
            )
        }
    }
    return count
}

function canCarry(actor: GameCharacter, stock: number, quantity: number) {
    return (
        stock + quantity <= rules.stopAt &&
        canAcceptInventoryItem(actor.inventory, {
            itemId: 'food',
            instanceId: '',
            quantity,
        })
    )
}

function availableDrop(
    actor: GameCharacter,
    item: WorldItemSnapshot,
    stock: number,
    realNow: number
): boolean {
    return (
        item.itemId === 'food' &&
        (item.expiresAt ?? Infinity) > realNow &&
        canCarry(actor, stock, item.quantity ?? 1)
    )
}

export function appleInReach(
    actor: GameCharacter,
    room: GameRoom,
    target: AppleTarget,
    stock: number
): boolean | undefined {
    const nav = room.navigationFor(actor)
    if (target.kind === 'tree') {
        const tree = room
            .adventureForWorkers()
            .resourceSnapshot(actor.locationId, target.id)[0]
        return tree !== undefined &&
            availableTree(tree) &&
            canCarry(actor, stock, 1)
            ? resourceReachable(actor, tree.bounds, nav)
            : undefined
    }
    const drop = room
        .scenarioEnvironment(actor)
        .items.find((item) => item.id === target.id)
    if (
        drop === undefined ||
        !availableDrop(actor, drop, stock, room.realNow())
    ) {
        return undefined
    }
    return (
        distance(actor.position, drop.position) <= pickupRadius &&
        nav.hasLineOfSight(actor.position, drop.position)
    )
}

export function findTravelApple(
    actor: GameCharacter,
    room: GameRoom,
    stock: number,
    canDetour: boolean
): { target: AppleTarget; path: Vector2[] } | undefined {
    if (!canCarry(actor, stock, 1)) {
        return undefined
    }
    const nav = room.navigationFor(actor)
    const realNow = room.realNow()
    const near = (a: { position: Vector2 }, b: { position: Vector2 }) =>
        distance(a.position, actor.position) -
        distance(b.position, actor.position)
    const drops = room
        .scenarioEnvironment(actor)
        .items.filter((item) => availableDrop(actor, item, stock, realNow))
        .sort(near)
    for (const item of drops) {
        const gap = distance(actor.position, item.position)
        if (
            gap >
                Math.max(pickupRadius, rules.pathTiles * nav.grid.tileWidth) ||
            !nav.hasLineOfSight(actor.position, item.position)
        ) {
            continue
        }
        const path =
            gap <= pickupRadius
                ? []
                : canDetour
                  ? shortApproach(actor, nav, item.position)
                  : undefined
        if (path !== undefined) {
            return { target: { kind: 'item', id: item.id }, path }
        }
    }
    const trees = room
        .adventureForWorkers()
        .resourceSnapshot(actor.locationId)
        .filter(availableTree)
        .sort(near)
    for (const tree of trees) {
        const path = treeApproach(actor, nav, tree, canDetour)
        if (path !== undefined) {
            return { target: { kind: 'tree', id: tree.id }, path }
        }
    }
    return undefined
}

function treeApproach(
    actor: GameCharacter,
    nav: NavigationService,
    tree: AppleTree,
    canDetour: boolean
): Vector2[] | undefined {
    if (resourceReachable(actor, tree.bounds, nav)) {
        return []
    }
    const limit = rules.pathTiles * nav.grid.tileWidth
    if (
        !canDetour ||
        distance(actor.position, tree.position) >
            limit + Math.max(tree.bounds.width, tree.bounds.height)
    ) {
        return
    }
    for (const point of interactionApproachPoints(
        actor.position,
        [tree.bounds],
        12
    )) {
        if (
            distance(actor.position, point) > limit ||
            !nav.hasLineOfSight(actor.position, point) ||
            !resourceReachable({ position: point }, tree.bounds, nav)
        ) {
            continue
        }
        const path = shortApproach(actor, nav, point)
        if (path !== undefined) {
            return path
        }
    }
    return undefined
}

function shortApproach(
    actor: GameCharacter,
    nav: NavigationService,
    point: Vector2
) {
    const limit = nav.grid.tileWidth * rules.pathTiles
    const path = findActorPath(
        nav,
        actor,
        point,
        actor.position,
        (tile) =>
            outsideUnchosenPassages(nav, tile) &&
            distance(actor.position, nav.tileToWorld(tile)) <=
                limit + nav.grid.tileWidth
    )
    let length = 0
    let previous = actor.position
    for (const step of path) {
        length += distance(previous, step)
        if (length > limit || !insideTravelEdges(step, nav)) {
            return
        }
        previous = step
    }
    return path.length > 0 ? path : undefined
}
