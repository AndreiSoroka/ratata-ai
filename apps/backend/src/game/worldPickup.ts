import type {
    GameEventPayload,
    PickupItemClientMessage,
    Vector2,
    WorldItemSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { spoilExpiredItem } from './foodSpoilage'
import {
    addInventoryItem,
    type InventoryItemInstance,
    itemQuantity,
} from './inventory'
import { resetMartyrStreak } from './martyr'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { canPerformSkillAction } from './skillProgression'
import { revealOnNoise } from './stealth'
import { parkCart } from './worldCart'
import { withWorldSound } from './worldSound'

export const pickupRadius = 24

export interface LooseWorldItem {
    id: string
    item: InventoryItemInstance
    position: Vector2
    harvestedBy?: string | undefined
}

export function snapshotLooseItem(item: LooseWorldItem): WorldItemSnapshot {
    const quantity = itemQuantity(item.item)
    return {
        id: item.id,
        itemId: item.item.itemId,
        ...(quantity === 1 ? {} : { quantity }),
        ...(item.item.expiresAt === undefined
            ? {}
            : { expiresAt: item.item.expiresAt }),
        position: item.position,
    }
}

export function looseItemLanding(
    navigation: NavigationService,
    position: Vector2,
    origin: Vector2
): Vector2 {
    return !navigation.isSolidTile(navigation.worldToTile(position)) &&
        navigation.hasLineOfSight(origin, position)
        ? position
        : origin
}

export type PickupRequest = (
    actor: GameCharacter,
    worldItemId: string | undefined,
    now: number
) => GameEventPayload[]

export function parsePickupCommand(
    record: Record<string, unknown>
): PickupItemClientMessage | undefined {
    if (!Object.hasOwn(record, 'worldItemId')) {
        return { type: 'pickup_item' }
    }
    const id = record['worldItemId']
    return typeof id === 'string' && id.trim().length > 0 && id.length <= 100
        ? { type: 'pickup_item', worldItemId: id }
        : undefined
}

export function pickupWorldItem(
    actor: GameCharacter,
    items: Map<string, LooseWorldItem>,
    locationId: string,
    worldItemId: string | undefined,
    now: number,
    navigation?: NavigationService,
    realNow = Date.now
): GameEventPayload[] {
    if (
        actor.locationId !== locationId ||
        !canPerformSkillAction(actor, now) ||
        actor.tags.has('state.retired')
    ) {
        return []
    }
    const item =
        worldItemId === undefined
            ? nearestItem(actor.position, items.values(), navigation)
            : items.get(worldItemId)
    if (
        item === undefined ||
        distance(actor.position, item.position) > pickupRadius ||
        (navigation !== undefined &&
            !navigation.hasLineOfSight(actor.position, item.position))
    ) {
        return []
    }
    item.item = spoilExpiredItem(item.item, realNow())
    if (!addInventoryItem(actor.inventory, item.item)) {
        return []
    }
    parkCart(actor)
    resetMartyrStreak(actor)
    revealOnNoise(actor)
    items.delete(item.id)
    return [
        withWorldSound(
            {
                actorId: actor.id,
                itemId: item.item.itemId,
                kind: 'item_pickup',
            },
            'pickup',
            locationId,
            item.position
        ),
    ]
}

function nearestItem(
    position: Vector2,
    items: Iterable<LooseWorldItem>,
    navigation?: NavigationService
): LooseWorldItem | undefined {
    return [...items]
        .map((item) => ({ distance: distance(position, item.position), item }))
        .filter(
            (candidate) =>
                candidate.distance <= pickupRadius &&
                (navigation === undefined ||
                    navigation.hasLineOfSight(
                        position,
                        candidate.item.position
                    ))
        )
        .sort((a, b) => a.distance - b.distance)[0]?.item
}
