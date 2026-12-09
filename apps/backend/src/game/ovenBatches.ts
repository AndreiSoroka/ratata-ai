import {
    COOKING_RECIPES,
    type CookingRecipeId,
    type OvenQuantity,
    type OvenSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { ovenCookingSnapshot, recordCookSuccess } from './cookingPractice'
import { createItemInstance, type InventoryItemInstance } from './inventory'
import type { NavigationService } from './navigation'
import type { WorldObjectDefinition } from './worldObjectData'
import { workstationReachable } from './worldObjectReach'

export type CompleteBakerBatch = (
    batchId: string,
    outputs: InventoryItemInstance[],
    now: number
) => void

export interface WorkingBatch {
    status: 'working'
    batchId: string
    site: WorldObjectDefinition
    baker: GameCharacter
    recipeId: CookingRecipeId
    quantity: OvenQuantity
    startedAt: number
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
    outputs: InventoryItemInstance[]
}

interface BurntBatch {
    status: 'burnt'
    batchId: string
}

export type OvenBatch = WorkingBatch | ReadyBatch | BurntBatch

export function finishOvenPortions(
    batch: WorkingBatch,
    realNow: number,
    random: () => number
): InventoryItemInstance[] {
    const { output: itemId } = COOKING_RECIPES[batch.recipeId]
    const outputs: InventoryItemInstance[] = []
    for (let portion = 0; portion < batch.quantity; portion += 1) {
        if (random() < batch.successChance) {
            outputs.push(
                createItemInstance(
                    itemId,
                    1,
                    realNow,
                    batch.shelfLifeMultiplier
                )
            )
            if (batch.baker.alive) {
                recordCookSuccess(batch.baker)
            }
        }
    }
    return outputs
}

export function projectOvenBatch(
    batch: OvenBatch | undefined,
    viewer: GameCharacter | undefined,
    now: number,
    navigationForLocation?: (id: string) => NavigationService
): OvenSnapshot {
    const cooking = ovenCookingSnapshot(viewer)
    switch (batch?.status) {
        case 'working':
            return {
                cooking,
                status: batch.status,
                batchId: batch.batchId,
                startedAt: batch.startedAt,
                readyAt: batch.readyAt,
                recipeId: batch.recipeId,
                quantity: batch.quantity,
            }
        case 'ready': {
            const first = batch.outputs[0]
            if (first === undefined) {
                return { cooking, status: 'idle' }
            }
            return {
                cooking,
                status: batch.status,
                batchId: batch.batchId,
                itemId: first.itemId,
                quantity: batch.outputs.length,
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
