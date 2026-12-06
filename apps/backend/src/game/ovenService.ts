import { randomUUID } from 'node:crypto'

import {
    authoredMessage,
    type AuthoredTextKey,
    BAKED_ITEM_DEFINITIONS,
    COOKING_RECIPES,
    type CookingIngredients,
    type CookingRecipeId,
    OVEN_OWNER_RESERVATION_MS,
    type OvenClientMessage,
    type OvenSnapshot,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import {
    cookingParameters,
    knowsCookingRecipe,
    recordCookSuccess,
} from './cookingPractice'
import { spoilExpiredItem, spoilInventoryInPlace } from './foodSpoilage'
import {
    addInventoryItem,
    consumeInventoryItems,
    createItemInstance,
    type InventoryItemInstance,
} from './inventory'
import type { NavigationService } from './navigation'
import { setAuthoredNotice } from './notices'
import {
    canCollectBatch,
    canUseOven,
    type CompleteBakerBatch,
    type OvenBatch,
    projectOvenBatch,
    type WorkingBatch,
} from './ovenBatches'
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

    public isAvailable(ovenId: string): boolean {
        const batch = this.batches.get(ovenId)
        return batch === undefined || batch.status === 'burnt'
    }

    public snapshot(
        ovenId: string,
        viewer: GameCharacter | undefined,
        now: number
    ): OvenSnapshot {
        return projectOvenBatch(
            this.batches.get(ovenId),
            viewer,
            now,
            this.realNow(),
            this.navigationForLocation
        )
    }

    public handle(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: OvenClientMessage,
        navigation: NavigationService | undefined,
        now: number
    ): AdventureActionResult {
        const argument =
            message.type === 'oven_start' ? message.recipeId : message.batchId
        const signature = JSON.stringify([
            message.type,
            message.ovenId,
            argument,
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
                  : this.startPlayer(actor, state, site, message.recipeId, now)
        receipts.set(message.requestId, { signature, result })
        this.receipts.set(actor, receipts)
        return result
    }

    public startBaker(
        actor: GameCharacter,
        site: WorldObjectDefinition,
        recipeId: CookingRecipeId,
        navigation: NavigationService,
        now: number,
        consume: (cost: CookingIngredients) => boolean,
        complete: CompleteBakerBatch
    ): string | undefined {
        const oven = this.findOven(actor.locationId, site.id)
        if (
            oven === undefined ||
            !this.isAvailable(oven.id) ||
            !workstationReachable(actor, oven, navigation, now) ||
            !knowsCookingRecipe(actor, recipeId) ||
            !consume(COOKING_RECIPES[recipeId].ingredients)
        ) {
            return undefined
        }
        return this.begin(actor, oven, recipeId, now, complete)
    }

    public spoilOutput(realNow: number): void {
        for (const batch of this.batches.values()) {
            if (batch.status === 'ready') {
                batch.output = spoilExpiredItem(batch.output, realNow)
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
        recipeId: CookingRecipeId,
        now: number
    ): AdventureActionResult {
        if (!this.isAvailable(site.id)) {
            return rejected(state, 'oven.busy')
        }
        if (!knowsCookingRecipe(actor, recipeId)) {
            return rejected(state, 'oven.recipeLocked')
        }
        spoilInventoryInPlace(actor.inventory, this.realNow())
        if (
            !consumeInventoryItems(
                actor.inventory,
                COOKING_RECIPES[recipeId].ingredients
            )
        ) {
            return rejected(state, 'oven.missingIngredients')
        }
        this.begin(actor, site, recipeId, now)
        return accepted(state, 'oven.started')
    }

    private begin(
        actor: GameCharacter,
        site: WorldObjectDefinition,
        recipeId: CookingRecipeId,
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
        if (this.random() >= batch.successChance) {
            this.batches.set(site.id, { status: 'burnt', batchId })
            if (batch.completeBaker !== undefined) {
                batch.completeBaker(batchId, undefined, now)
            } else if (baker.connected && baker.alive) {
                setAuthoredNotice(this.stateFor(baker.id), 'oven.burnt')
            }
            return
        }
        recordCookSuccess(baker)
        const { output: itemId } = COOKING_RECIPES[batch.recipeId]
        const output: InventoryItemInstance = {
            ...createItemInstance(itemId),
            expiresAt:
                this.realNow() +
                BAKED_ITEM_DEFINITIONS[itemId].shelfLifeMs *
                    batch.shelfLifeMultiplier,
        }
        if (batch.completeBaker !== undefined) {
            this.batches.delete(site.id)
            batch.completeBaker(batchId, output, now)
            return
        }
        const reachable =
            canUseOven(baker) &&
            workstationReachable(baker, site, navigation, now)
        if (reachable && addInventoryItem(baker.inventory, output)) {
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
            output,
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
        batch.output = spoilExpiredItem(batch.output, this.realNow())
        if (!addInventoryItem(actor.inventory, batch.output)) {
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

function rejected(
    state: PlayerAdventure,
    key: AuthoredTextKey
): AdventureActionResult {
    return {
        accepted: false,
        error: setAuthoredNotice(state, key),
        errorMessage: authoredMessage(key),
        events: [],
    }
}
