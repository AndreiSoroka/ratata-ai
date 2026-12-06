import type { CookingRecipeId, OvenSnapshot } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { ovenCookingSnapshot } from './cookingPractice'
import { spoilExpiredItem } from './foodSpoilage'
import type { InventoryItemInstance } from './inventory'
import type { NavigationService } from './navigation'
import type { WorldObjectDefinition } from './worldObjectData'
import { workstationReachable } from './worldObjectReach'

export type CompleteBakerBatch = (
    batchId: string,
    item: InventoryItemInstance | undefined,
    now: number
) => void

export interface WorkingBatch {
    status: 'working'
    batchId: string
    site: WorldObjectDefinition
    baker: GameCharacter
    recipeId: CookingRecipeId
    readyAt: number
    successChance: number
    shelfLifeMultiplier: number
    completeBaker?: CompleteBakerBatch
}

interface ReadyBatch {
    status: 'ready'
    site: WorldObjectDefinition
    batchId: string
    ownerId: string
    ownerOnlyUntil: number
    output: InventoryItemInstance
}

interface BurntBatch {
    status: 'burnt'
    batchId: string
}

export type OvenBatch = WorkingBatch | ReadyBatch | BurntBatch

export function projectOvenBatch(
    batch: OvenBatch | undefined,
    viewer: GameCharacter | undefined,
    now: number,
    realNow: number,
    navigationForLocation?: (id: string) => NavigationService
): OvenSnapshot {
    const cooking = ovenCookingSnapshot(viewer)
    switch (batch?.status) {
        case 'working':
            return {
                cooking,
                status: batch.status,
                batchId: batch.batchId,
                readyAt: batch.readyAt,
                recipeId: batch.recipeId,
            }
        case 'ready':
            return {
                cooking,
                status: batch.status,
                batchId: batch.batchId,
                itemId: spoilExpiredItem(batch.output, realNow).itemId,
                ownerOnlyUntil: batch.ownerOnlyUntil,
                canCollect:
                    viewer !== undefined &&
                    canUseOven(viewer) &&
                    canCollectBatch(batch, viewer, now) &&
                    workstationReachable(
                        viewer,
                        batch.site,
                        navigationForLocation?.(batch.site.locationId),
                        now
                    ),
            }
        case 'burnt':
            return { cooking, ...batch }
        default:
            return { cooking, status: 'idle' }
    }
}

export function canUseOven(actor: GameCharacter): boolean {
    return (
        actor.alive &&
        (actor.controllerKind !== 'network_player' || actor.connected) &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired')
    )
}

export function canCollectBatch(
    batch: ReadyBatch,
    actor: GameCharacter,
    now: number
): boolean {
    return (
        actor.locationId === batch.site.locationId &&
        (actor.id === batch.ownerId || now >= batch.ownerOnlyUntil)
    )
}
