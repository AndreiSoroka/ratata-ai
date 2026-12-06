import type { CityState } from './cityEconomyStock'
import { creditWallet } from './corpseWallet'
import {
    activeCustomerOrder,
    completeCustomerOrder,
    type CustomerOrder,
    releaseCustomerOrder,
    retryCustomerOrder,
} from './craftOrderState'
import { spoilExpiredItem } from './foodSpoilage'
import type { InventoryItemInstance } from './inventory'
import { setAuthoredNotice } from './notices'

const maxBakingAttempts = 3

export function startOrderBatch(
    order: CustomerOrder | undefined,
    batchId: string
): void {
    if (order === undefined || !activeCustomerOrder(order)) {
        return
    }
    order.started = true
    order.status = 'in_oven'
    order.batchId = batchId
    order.bakingAttempts = (order.bakingAttempts ?? 0) + 1
}

export function resolveOrderBatch(
    order: CustomerOrder,
    item: InventoryItemInstance | undefined,
    city: CityState | undefined,
    now: number
): boolean {
    delete order.batchId
    order.started = false
    if (item !== undefined) {
        return completeCustomerOrder(order, item, city, now)
    }
    if (order.status === 'cancelled') {
        return true
    }
    if ((order.bakingAttempts ?? 0) >= maxBakingAttempts) {
        refundBakeryOrder(order)
    } else {
        retryCustomerOrder(order)
    }
    return true
}

export function spoilOrderOutput(order: CustomerOrder, realNow: number): void {
    if (order.output === undefined) {
        return
    }
    const output = spoilExpiredItem(order.output, realNow)
    if (output.itemId === 'spoiled_food') {
        delete order.output
        refundBakeryOrder(order)
    } else {
        order.output = output
    }
}

export function cancelBakeryOrder(
    order: CustomerOrder,
    city: CityState | undefined,
    now: number
): void {
    delete order.batchId
    order.started = false
    releaseCustomerOrder(order, city, now)
    refundBakeryOrder(order)
}

function refundBakeryOrder(order: CustomerOrder): void {
    order.status = 'cancelled'
    const receipt = `${order.id}:refund`
    if (
        !order.wallet.rewardKeys.has(receipt) &&
        creditWallet(order.wallet, order.deposit)
    ) {
        order.wallet.rewardKeys.add(receipt)
        order.depositRefunded = true
        setAuthoredNotice(order.wallet, 'order.refunded', {
            gold: order.deposit,
        })
    }
}
