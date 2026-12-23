import { randomUUID } from 'node:crypto'

import {
    type AuthoredTextKey,
    COOKING_RECIPES,
    type CookingIngredients,
    type CookingRecipeId,
    isOvenQuantity,
    OVEN_OWNER_RESERVATION_MS,
    ovenBatchCosts,
    type OvenClientMessage,
    type OvenQuantity,
    type OvenSnapshot,
    workshopItemNotice,
    workshopMaterialShortfall,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { cookingParameters, knowsCookingRecipe } from './cookingPractice'
import { spoilExpiredItems, spoilInventoryInPlace } from './foodSpoilage'
import { addInventoryItems, consumeInventoryItems } from './inventory'
import type { NavigationService } from './navigation'
import { rejectAdventureAction as rejected, setAuthoredNotice } from './notices'
import {
    canCollectBatch,
    canUseOven,
    type CompleteBakerBatch,
    finishOvenPortions,
    type OvenBatch,
    projectOvenBatch,
    type WorkingBatch,
} from './ovenBatches'
import { availableItemQuantity } from './rewardReservations'
import { parkCart } from './worldCart'
import type { WorldObjectDefinition } from './worldObjectData'
import { workstationReachable } from './worldObjectReach'
import type { WorldObjects } from './worldObjects'

interface OvenReceipt {
    signature: string
    result: AdventureActionResult
}

export class OvenService {
    private readonly batches = new Map<string, OvenBatch>()
    private readonly receipts = new WeakMap<
        GameCharacter,
        Map<string, OvenReceipt>
    >()

    public constructor(
        private readonly objects: () => WorldObjects,
        private readonly stateFor: (id: string) => PlayerAdventure,
        private readonly realNow = Date.now,
        private readonly random = Math.random,
        private readonly navigationForLocation?: (
            id: string
        ) => NavigationService
    ) {}

    public findOven(locationId: string, ovenId?: string) {
        return this.objects().workstation('oven', locationId, ovenId)
    }

    public removeIdleOven(ovenId: string): void {
        if (this.isAvailable(ovenId)) {
            this.batches.delete(ovenId)
        }
    }

    public isAvailable(ovenId: string): boolean {
        const batch = this.batches.get(ovenId)
        return batch === undefined || batch.status === 'burnt'
    }

    public snapshot(
        ovenId: string,
        viewer: GameCharacter | undefined,
        now: number
    ): OvenSnapshot {
        const batch = this.batches.get(ovenId)
        if (batch?.status === 'ready') {
            batch.outputs = spoilExpiredItems(batch.outputs, this.realNow())
        }
        return projectOvenBatch(batch, viewer, now, this.navigationForLocation)
    }

    public handle(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: OvenClientMessage,
        navigation: NavigationService | undefined,
        now: number
    ): AdventureActionResult {
        const signature = JSON.stringify([
            message.type,
            message.ovenId,
            ...(message.type === 'oven_start'
                ? [message.recipeId, message.quantity ?? 1]
                : [message.batchId]),
        ])
        const receipts =
            this.receipts.get(actor) ?? new Map<string, OvenReceipt>()
        const previous = receipts.get(message.requestId)
        if (previous !== undefined) {
            return previous.signature === signature
                ? previous.result
                : rejected(state, 'oven.requestUsed')
        }
        const site = this.findOven(actor.locationId, message.ovenId)
        const result =
            !canUseOven(actor) ||
            site === undefined ||
            !workstationReachable(actor, site, navigation, now)
                ? rejected(state, 'oven.unavailable')
                : message.type === 'oven_collect'
                  ? this.collect(actor, state, message, now)
                  : this.startPlayer(actor, state, site, message, now)
        receipts.set(message.requestId, { signature, result })
        this.receipts.set(actor, receipts)
        return result
    }

    public startBaker(
        actor: GameCharacter,
        site: WorldObjectDefinition,
        recipeId: CookingRecipeId,
        quantity: OvenQuantity,
        navigation: NavigationService,
        now: number,
        consume: (cost: CookingIngredients) => boolean,
        complete: CompleteBakerBatch
    ): string | undefined {
        const oven = this.findOven(actor.locationId, site.id)
        if (
            !canUseOven(actor) ||
            oven === undefined ||
            !this.isAvailable(oven.id) ||
            !workstationReachable(actor, oven, navigation, now) ||
            !knowsCookingRecipe(actor, recipeId) ||
            !isOvenQuantity(quantity) ||
            !consume(ovenBatchCosts(recipeId, quantity))
        ) {
            return undefined
        }
        return this.begin(actor, oven, recipeId, quantity, now, complete)
    }

    public spoilOutput(realNow: number): void {
        for (const batch of this.batches.values()) {
            if (batch.status === 'ready') {
                batch.outputs = spoilExpiredItems(batch.outputs, realNow)
            }
        }
    }

    public update(
        now: number,
        navigationFor: (id: string) => NavigationService
    ): void {
        this.spoilOutput(this.realNow())
        for (const batch of this.batches.values()) {
            if (batch.status === 'working' && now >= batch.readyAt) {
                this.complete(batch, now, navigationFor(batch.site.locationId))
            }
        }
    }

    private startPlayer(
        actor: GameCharacter,
        state: PlayerAdventure,
        site: WorldObjectDefinition,
        {
            recipeId,
            quantity = 1,
        }: Extract<OvenClientMessage, { type: 'oven_start' }>,
        now: number
    ): AdventureActionResult {
        if (!this.isAvailable(site.id)) {
            return rejected(state, 'oven.busy')
        }
        if (!knowsCookingRecipe(actor, recipeId)) {
            return rejected(
                state,
                workshopItemNotice(
                    'oven.recipeLocked',
                    COOKING_RECIPES[recipeId].output
                )
            )
        }
        if (!isOvenQuantity(quantity)) {
            return rejected(state, 'oven.invalidQuantity')
        }
        spoilInventoryInPlace(actor.inventory, this.realNow())
        const costs = ovenBatchCosts(recipeId, quantity)
        const shortage = workshopMaterialShortfall(
            'oven.missingIngredients',
            costs,
            (itemId) => availableItemQuantity(actor.inventory, itemId)
        )
        if (shortage !== undefined) {
            return rejected(state, shortage)
        }
        if (!consumeInventoryItems(actor.inventory, costs)) {
            return rejected(state, 'workshop.inventoryUnavailable')
        }
        this.begin(actor, site, recipeId, quantity, now)
        return accepted(state, 'oven.started')
    }

    private begin(
        actor: GameCharacter,
        site: WorldObjectDefinition,
        recipeId: CookingRecipeId,
        quantity: OvenQuantity,
        now: number,
        completeBaker?: CompleteBakerBatch
    ): string {
        parkCart(actor)
        cancelCharacterControl(actor)
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        const { durationMs, successChance, shelfLifeMultiplier } =
            cookingParameters(actor)
        const batchId = randomUUID()
        this.batches.set(site.id, {
            status: 'working',
            batchId,
            site,
            baker: actor,
            recipeId,
            quantity,
            startedAt: now,
            readyAt: now + durationMs,
            successChance,
            shelfLifeMultiplier,
            ...(completeBaker === undefined ? {} : { completeBaker }),
        })
        return batchId
    }

    private complete(
        batch: WorkingBatch,
        now: number,
        navigation: NavigationService
    ): void {
        const { batchId, site, baker } = batch
        const outputs = finishOvenPortions(batch, this.realNow(), this.random)
        if (outputs.length === 0) {
            this.batches.set(site.id, { status: 'burnt', batchId })
            if (batch.completeBaker !== undefined) {
                batch.completeBaker(batchId, outputs, now)
            } else if (baker.connected && baker.alive) {
                setAuthoredNotice(this.stateFor(baker.id), 'oven.burnt')
            }
            return
        }
        if (batch.completeBaker !== undefined) {
            this.batches.delete(site.id)
            batch.completeBaker(batchId, outputs, now)
            return
        }
        const reachable =
            canUseOven(baker) &&
            workstationReachable(baker, site, navigation, now)
        if (reachable && addInventoryItems(baker.inventory, outputs)) {
            this.batches.delete(site.id)
            setAuthoredNotice(this.stateFor(baker.id), 'oven.collected')
            return
        }
        this.batches.set(site.id, {
            status: 'ready',
            site,
            batchId,
            ownerId: baker.id,
            ownerOnlyUntil: now + OVEN_OWNER_RESERVATION_MS,
            outputs,
        })
        if (reachable) {
            setAuthoredNotice(this.stateFor(baker.id), 'oven.ready')
        }
    }

    private collect(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: Extract<OvenClientMessage, { type: 'oven_collect' }>,
        now: number
    ): AdventureActionResult {
        const batch = this.batches.get(message.ovenId)
        if (batch?.status !== 'ready' || batch.batchId !== message.batchId) {
            return rejected(state, 'oven.noBatch')
        }
        if (!canCollectBatch(batch, actor, now)) {
            return rejected(state, 'oven.reserved')
        }
        batch.outputs = spoilExpiredItems(batch.outputs, this.realNow())
        if (!addInventoryItems(actor.inventory, batch.outputs)) {
            return rejected(state, 'notice.noCraftingSpace')
        }
        this.batches.delete(message.ovenId)
        return accepted(state, 'oven.collected')
    }
}

function accepted(
    state: PlayerAdventure,
    key: AuthoredTextKey
): AdventureActionResult {
    setAuthoredNotice(state, key)
    return { accepted: true, error: null, events: [] }
}
