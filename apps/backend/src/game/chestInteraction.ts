import {
    type AuthoredPhrase,
    authoredPhrase,
    type AuthoredTextKey,
    CART_CAPACITY,
    CHEST_CAPACITY,
    CHEST_INTERACTION_RANGE,
    chestInteractionDistance,
    containerAcceptsItem,
    containerBounds,
    type GameEventPayload,
    isStorageKind,
    type ItemId,
    storageCapacities,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { breakHeartSeal } from './heartSeals'
import {
    canAddInventoryItems,
    type InventoryItemInstance,
    itemQuantity,
    transferInventoryItem,
    transferInventoryQuantity,
} from './inventory'
import { resetMartyrStreak } from './martyr'
import { clamp, distance } from './math'
import type { NavigationService } from './navigation'
import { availableInventoryQuantity } from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'
import { revealOnNoise } from './stealth'
import { isFixedLootContainer, type WorldChest } from './worldChest'
import { dropPosition, isPointInZones } from './worldInventoryHelpers'
import { withWorldSound } from './worldSound'

export type { WorldChest } from './worldChest'
export { createWorldChests } from './worldChestPlacement'

export function chestOpenRefusal(
    actor: GameCharacter,
    position: Vector2,
    navigation: NavigationService,
    locationId: string,
    now: number,
    bounds?: WorldObjectBounds
): string | undefined {
    return chestOpenRefusalPhrase(
        actor,
        position,
        navigation,
        locationId,
        now,
        bounds
    )?.text
}

export function chestOpenRefusalPhrase(
    actor: GameCharacter,
    position: Vector2,
    navigation: NavigationService,
    locationId: string,
    now: number,
    bounds?: WorldObjectBounds
): AuthoredPhrase | undefined {
    if (!canPerformSkillAction(actor, now) || actor.tags.has('state.retired')) {
        return authoredPhrase('container.chestUnavailableNow')
    }
    if (actor.locationId !== locationId) {
        return authoredPhrase('container.chestOtherLocation')
    }
    if (
        chestInteractionDistance(actor.position, position, bounds) >
        CHEST_INTERACTION_RANGE
    ) {
        return authoredPhrase('container.chestApproach')
    }
    return chestHasLineOfSight(
        actor.position,
        position,
        navigation,
        CHEST_INTERACTION_RANGE + 1,
        bounds
    )
        ? undefined
        : authoredPhrase('container.chestObstructed')
}

export function chestHasLineOfSight(
    actor: Vector2,
    position: Vector2,
    navigation: NavigationService,
    maxDistance = Number.POSITIVE_INFINITY,
    bounds = containerBounds(position)
): boolean {
    const left = bounds.x,
        right = bounds.x + bounds.width
    const top = bounds.y,
        bottom = bounds.y + bounds.height
    const x = clamp(actor.x, left, right),
        y = clamp(actor.y, top, bottom)
    // A solid chest blocks its center. Reach an exterior edge without letting
    // the line cross the chest itself or a wall between the actor and that edge.
    const edges = [
        { x, y: top - 1 },
        { x, y: bottom + 1 },
        { x: left - 1, y },
        { x: right + 1, y },
    ]
    return edges.some(
        (edge) =>
            distance(actor, edge) <= maxDistance &&
            !navigation.isSolidTile(navigation.worldToTile(edge)) &&
            navigation.hasLineOfSight(actor, edge)
    )
}

export function chestNotice(
    actorId: string,
    notice: AuthoredPhrase | AuthoredTextKey = 'container.chestUnavailable'
): GameEventPayload[] {
    const phrase = typeof notice === 'string' ? authoredPhrase(notice) : notice
    return [{ kind: 'notice', actorId, audienceIds: [actorId], ...phrase }]
}

export function fixedLootContainersHitBy(
    chests: Iterable<WorldChest>,
    actor: GameCharacter,
    navigation: NavigationService
): WorldChest[] {
    return Array.from(chests).filter((chest) => {
        const { position, bounds } = chest
        const from = actor.position
        return (
            isFixedLootContainer(chest) &&
            isPointInZones(position, actor.attackZones) &&
            chestHasLineOfSight(from, position, navigation, undefined, bounds)
        )
    })
}

export function chestCapacity(chest: WorldChest): number | undefined {
    if (chest.kind === 'cart') {
        return CART_CAPACITY
    }
    if (isStorageKind(chest.kind)) {
        return storageCapacities[chest.kind]
    }
    return chest.kind === undefined || chest.kind === 'chest'
        ? CHEST_CAPACITY
        : undefined
}

export function chestHasLoot(chest: WorldChest): boolean {
    return chest.contents.length > 0 || (chest.gold ?? 0) > 0
}

export function transferToChest(
    actor: GameCharacter,
    chest: WorldChest,
    instanceId: string,
    quantity?: number
): InventoryItemInstance | 'full' | 'wrong_item' | undefined {
    const capacity = chestCapacity(chest) ?? Infinity
    const source = actor.inventory
    const destination = chest.contents
    const item = source.find((entry) => entry.instanceId === instanceId)
    if (item === undefined) {
        return undefined
    }
    if (!containerAcceptsItem(chest.kind, item.itemId)) {
        return 'wrong_item'
    }
    const transferred =
        quantity === undefined
            ? transferInventoryItem(source, destination, instanceId, capacity)
            : transferInventoryQuantity(
                  source,
                  destination,
                  instanceId,
                  quantity,
                  capacity
              )
    if (transferred !== undefined || capacity === Infinity) {
        return transferred
    }
    // Only report capacity if this deposit would otherwise be allowed.
    const amount = quantity ?? itemQuantity(item)
    return amount <= availableInventoryQuantity(source, instanceId) &&
        canAddInventoryItems(
            destination,
            [{ ...item, quantity: amount }],
            Infinity
        )
        ? 'full'
        : undefined
}

export function chestPickup(
    actor: GameCharacter,
    chest: WorldChest,
    item: InventoryItemInstance
): GameEventPayload {
    revealOnNoise(actor)
    breakHeartSeal(chest, item.instanceId)
    resetMartyrStreak(actor)
    return {
        kind: 'item_pickup',
        actorId: actor.id,
        chestId: chest.id,
        itemId: item.itemId,
        audienceIds: [actor.id],
    }
}

export function revealChestContents(
    actor: GameCharacter,
    chest: WorldChest,
    drop: (item: InventoryItemInstance, position: Vector2) => void
): GameEventPayload[] {
    if (chest.opened && chest.contents.length === 0) {
        return []
    }
    const contents = chest.contents.splice(0)
    chest.opened = true
    for (const [index, item] of contents.entries()) {
        breakHeartSeal(chest, item.instanceId)
        drop(item, dropPosition(chest.position, index))
    }
    return [chestOpened(actor, chest)]
}

export function chestOpened(
    actor: GameCharacter,
    chest: WorldChest
): GameEventPayload {
    revealOnNoise(actor)
    return withWorldSound(
        { actorId: actor.id, chestId: chest.id, kind: 'chest_open' },
        'chestOpen',
        actor.locationId,
        chest.position,
        { sourceBounds: chest.bounds ?? containerBounds(chest.position) }
    )
}

export function findNearestChest(
    chests: Iterable<WorldChest>,
    position: Vector2,
    itemId?: ItemId
): WorldChest | undefined {
    const nearby = [...chests]
        .map((chest) => ({
            chest,
            distance: chestInteractionDistance(
                position,
                chest.position,
                chest.bounds
            ),
        }))
        .filter((candidate) => candidate.distance <= CHEST_INTERACTION_RANGE)
        .sort((a, b) => a.distance - b.distance)
    const compatible =
        itemId === undefined
            ? undefined
            : nearby.find(({ chest }) =>
                  containerAcceptsItem(chest.kind, itemId)
              )
    return (compatible ?? nearby[0])?.chest
}
