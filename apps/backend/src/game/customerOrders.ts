import {
    BAKER_NPC_ID,
    type CraftOrderClientMessage,
    type CraftOrderSnapshot,
    type MarketSnapshot,
    workshopFor,
    type WorkshopSnapshot,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import {
    cancelBakeryOrder,
    resolveOrderBatch,
    spoilOrderOutput,
    startOrderBatch,
} from './bakeryOrderState'
import type { GameCharacter } from './character'
import type { MarketResult } from './cityEconomy'
import type { CityState } from './cityEconomyStock'
import {
    activeCustomerOrder,
    claimCustomerOrder,
    completeCustomerOrder,
    type CustomerOrder,
    customerOrderFinder,
    ok,
    orderPrice,
    orderRecipe,
    orderSnapshot,
    reject,
    releaseCustomerOrder,
    retryCustomerOrder,
    workshopOffers,
    type WorkshopRecipe,
    workshopRecipe,
} from './craftOrderState'
import type { InventoryItemInstance } from './inventory'
import { availableGold } from './rewardReservations'

/** Customer ownership and the actual reserved item outlive the owner's character record. */
export class CustomerOrders {
    private readonly orders = new Map<string, CustomerOrder>()
    private nextId = 1
    private readonly hasActive = customerOrderFinder(this.orders)
    public constructor(
        private readonly getCity: (id: string) => CityState | undefined,
        private readonly market: (
            cityId: string,
            now: number
        ) => MarketSnapshot | undefined,
        private readonly realNow: () => number
    ) {}

    public snapshot(ownerId: string): CraftOrderSnapshot[] {
        return [...this.orders.values()]
            .filter((order) => order.ownerId === ownerId)
            .map(orderSnapshot)
    }
    public workshopSnapshot(
        ownerId: string,
        npcId: string,
        now: number
    ): WorkshopSnapshot | undefined {
        const workshop = workshopFor(npcId)
        if (workshop === undefined) {
            return undefined
        }
        return {
            npcId,
            orders: this.snapshot(ownerId).filter(
                (order) => order.npcId === npcId
            ),
            offers: workshopOffers(
                workshop.items,
                this.market(workshop.cityId, now),
                this.hasActive(ownerId, npcId)
            ),
        }
    }

    public handle(
        actor: GameCharacter,
        artisan: GameCharacter,
        wallet: PlayerAdventure,
        message: CraftOrderClientMessage,
        now: number
    ): MarketResult {
        this.update(now)
        if (message.type === 'craft_order_place') {
            return this.place(actor, artisan, wallet, message, now)
        }
        const order = this.orders.get(message.orderId)
        if (order?.ownerId !== actor.id || order.npcId !== message.npcId) {
            return reject('order.notOwned')
        }
        if (message.type === 'craft_order_claim') {
            return claimCustomerOrder(
                actor,
                wallet,
                order,
                message.expectedRemaining
            )
        }
        if (!activeCustomerOrder(order)) {
            return reject('order.alreadyResolved')
        }
        order.status = 'cancelled'
        if (order.output !== undefined) {
            this.release(order, now)
        }
        return ok()
    }
    public update(now: number): void {
        this.spoilReservedOutputs()
        for (const order of this.orders.values()) {
            if (
                order.npcId === BAKER_NPC_ID &&
                order.artisan.tags.has('state.retired') &&
                activeCustomerOrder(order)
            ) {
                cancelBakeryOrder(order, this.getCity(order.cityId), now)
                continue
            }
            if (
                order.output !== undefined &&
                order.releaseAt !== undefined &&
                now >= order.releaseAt
            ) {
                this.release(order, now)
            } else if (
                !order.started &&
                activeCustomerOrder(order) &&
                order.status !== 'ready'
            ) {
                order.status =
                    orderRecipe(order, this.getCity(order.cityId)) === undefined
                        ? 'waiting_materials'
                        : 'queued'
            }
        }
    }
    public spoilReservedOutputs(): void {
        const now = this.realNow()
        for (const order of this.orders.values()) {
            spoilOrderOutput(order, now)
        }
    }
    public retireArtisan(npcId: string, now: number): void {
        if (npcId !== BAKER_NPC_ID) {
            return
        }
        this.spoilReservedOutputs()
        for (const order of this.orders.values()) {
            if (order.npcId === npcId && activeCustomerOrder(order)) {
                cancelBakeryOrder(order, this.getCity(order.cityId), now)
            }
        }
    }
    public retire(ownerId: string, now: number): void {
        for (const order of this.orders.values()) {
            if (
                order.ownerId !== ownerId ||
                !activeCustomerOrder(order) ||
                order.releaseAt !== undefined
            ) {
                continue
            }
            order.releaseAt = now + 600_000
            if (!order.started && order.output === undefined) {
                order.status = 'cancelled'
            }
        }
    }
    public hasPriority(npcId: string): boolean {
        return this.next(npcId) !== undefined
    }
    public next(
        npcId: string
    ): { id: string; recipe: WorkshopRecipe } | undefined {
        for (const order of this.orders.values()) {
            if (
                order.npcId !== npcId ||
                !activeCustomerOrder(order) ||
                order.status === 'ready' ||
                order.started
            ) {
                continue
            }
            const recipe = orderRecipe(order, this.getCity(order.cityId))
            if (recipe !== undefined) {
                return { id: order.id, recipe }
            }
        }
        return undefined
    }
    public started(orderId: string): void {
        const order = this.orders.get(orderId)
        if (order !== undefined) {
            order.started = true
            order.status = 'queued'
        }
    }
    public startedBaking(orderId: string, batchId: string): void {
        startOrderBatch(this.orders.get(orderId), batchId)
    }

    public resolveBaking(
        orderId: string,
        batchId: string,
        item: InventoryItemInstance | undefined,
        now: number
    ): boolean {
        const order = this.orders.get(orderId)
        if (order?.batchId !== batchId) {
            return false
        }
        return resolveOrderBatch(order, item, this.getCity(order.cityId), now)
    }

    public retry(orderId: string): void {
        const order = this.orders.get(orderId)
        if (order !== undefined) {
            retryCustomerOrder(order)
        }
    }

    public complete(
        orderId: string,
        item: InventoryItemInstance,
        now: number
    ): boolean {
        const order = this.orders.get(orderId)
        return (
            order !== undefined &&
            completeCustomerOrder(order, item, this.getCity(order.cityId), now)
        )
    }
    private place(
        actor: GameCharacter,
        artisan: GameCharacter,
        wallet: PlayerAdventure,
        message: Extract<
            CraftOrderClientMessage,
            { type: 'craft_order_place' }
        >,
        now: number
    ): MarketResult {
        const workshop = workshopFor(message.npcId)
        if (
            workshop?.cityId !== actor.locationId ||
            workshopRecipe(artisan, message.itemId) === undefined
        ) {
            return reject('order.unsupported')
        }
        const market = this.market(workshop.cityId, now)
        const row = market?.rows.find(
            (candidate) => candidate.itemId === message.itemId
        )
        if (row?.stock !== 0) {
            return reject('order.inStock')
        }
        if (this.hasActive(actor.id, message.npcId)) {
            return reject('order.activeOrder')
        }
        const fullPrice = orderPrice(market, message.itemId)
        if (fullPrice === undefined || fullPrice !== message.expectedTotal) {
            return reject('trade.priceChanged')
        }
        const deposit = Math.ceil(fullPrice / 2)
        if (availableGold(wallet) < deposit) {
            return reject('order.depositRequired')
        }
        const order: CustomerOrder = {
            id: `craft-order-${String(this.nextId++)}`,
            ownerId: actor.id,
            wallet,
            artisan,
            npcId: message.npcId,
            cityId: workshop.cityId,
            itemId: message.itemId,
            status: 'waiting_materials',
            fullPrice,
            deposit,
            remaining: fullPrice - deposit,
            createdAt: now,
            started: false,
        }
        if (orderRecipe(order, this.getCity(workshop.cityId)) !== undefined) {
            order.status = 'queued'
        }
        wallet.gold -= deposit
        this.orders.set(order.id, order)
        return ok()
    }

    private release(order: CustomerOrder, now: number): void {
        releaseCustomerOrder(order, this.getCity(order.cityId), now)
    }
}
