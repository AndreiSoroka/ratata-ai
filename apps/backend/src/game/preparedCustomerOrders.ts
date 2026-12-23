import type {
    CartographyNestorSnapshot,
    CartographyOrderWait,
    ItemId,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import type { MarketResult } from './cityEconomy'
import { creditWallet } from './corpseWallet'
import {
    claimCustomerOrder,
    type CustomerOrder,
    ok,
    reject,
    startCustomerOrder,
} from './craftOrderState'
import type { InventoryItemInstance } from './inventory'

interface Preparation {
    name: string
    coverage: number
    durationMs: number
    produce: (
        now: number
    ) => { output: InventoryItemInstance } | { waiting: CartographyOrderWait }
}

interface PreparedOrder extends CustomerOrder {
    preparation: Preparation
    readyAt?: number
    waiting?: CartographyOrderWait
}

/** Workshop orders with their own inputs and a bounded preparation time. */
export class PreparedCustomerOrders {
    private readonly orders = new Map<string, PreparedOrder>()
    private nextId = 1

    public snapshot(
        ownerId: string,
        npcId: string
    ): CartographyNestorSnapshot['orders'] {
        return [...this.orders.values()]
            .filter(
                (order) => order.ownerId === ownerId && order.npcId === npcId
            )
            .map(({ id, remaining, preparation, readyAt, waiting }) => ({
                id,
                name: preparation.name,
                coverage: preparation.coverage,
                remaining,
                ...(readyAt === undefined ? {} : { readyAt }),
                ...(waiting === undefined ? {} : { waiting }),
            }))
    }

    public place(
        actor: GameCharacter,
        artisan: GameCharacter,
        wallet: PlayerAdventure,
        itemId: ItemId,
        fullPrice: number,
        now: number,
        preparation: Preparation
    ): MarketResult {
        if (this.snapshot(actor.id, artisan.id).length > 0) {
            return reject('order.activeOrder')
        }
        const order = startCustomerOrder({
            id: `prepared-order-${String(this.nextId)}`,
            ownerId: actor.id,
            wallet,
            artisan,
            cityId: artisan.locationId,
            itemId,
            fullPrice,
            createdAt: now,
        })
        if (order === undefined) {
            return reject('order.depositRequired')
        }
        this.nextId += 1
        this.orders.set(order.id, { ...order, preparation })
        this.update(now)
        return ok()
    }

    public update(now: number): void {
        const busy = new Set(
            [...this.orders.values()]
                .filter(({ readyAt }) => readyAt !== undefined && readyAt > now)
                .map(({ npcId }) => npcId)
        )
        for (const order of this.orders.values()) {
            if (order.releaseAt !== undefined && order.releaseAt <= now) {
                this.orders.delete(order.id)
            } else if (order.readyAt !== undefined) {
                if (order.readyAt <= now) {
                    order.status = 'ready'
                }
            } else if (busy.has(order.npcId)) {
                order.waiting = { reason: 'queued' }
            } else if (this.prepare(order, now)) {
                busy.add(order.npcId)
            }
        }
    }

    private prepare(order: PreparedOrder, now: number): boolean {
        if (!order.artisan.alive || order.artisan.locationId !== order.cityId) {
            order.waiting = { reason: 'artisan_unavailable' }
            return false
        }
        const result = order.preparation.produce(now)
        if ('waiting' in result) {
            order.waiting = result.waiting
            return false
        }
        delete order.waiting
        order.output = result.output
        order.readyAt = now + order.preparation.durationMs
        order.status = 'queued'
        return true
    }

    public claim(
        actor: GameCharacter,
        wallet: PlayerAdventure,
        npcId: string,
        orderId: string,
        expectedRemaining: number,
        now: number
    ): MarketResult {
        const order = this.orders.get(orderId)
        if (order?.ownerId !== actor.id || order.npcId !== npcId) {
            return reject('order.notOwned')
        }
        this.update(now)
        const result = claimCustomerOrder(
            actor,
            wallet,
            order,
            expectedRemaining
        )
        if (result.accepted) {
            this.orders.delete(orderId)
        }
        return result
    }

    public retire(ownerId: string, now: number): void {
        for (const order of this.orders.values()) {
            if (order.ownerId !== ownerId || order.releaseAt !== undefined) {
                continue
            }
            if (order.output === undefined) {
                this.orders.delete(order.id)
            } else {
                order.releaseAt = now + 600_000
            }
        }
    }

    public retireArtisan(npcId: string): void {
        for (const order of this.orders.values()) {
            if (order.npcId === npcId) {
                creditWallet(order.wallet, order.deposit)
                this.orders.delete(order.id)
            }
        }
    }
}
