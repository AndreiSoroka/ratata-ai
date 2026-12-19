import {
    INVENTORY_CAPACITY,
    isConcreteItemId,
    isHerbItemId,
    type ItemId,
} from '@my-game-ratata/contracts'

import {
    createItemInstance,
    type InventoryItemInstance,
    itemQuantity,
} from './inventoryItems'
import {
    allowHerbStacks,
    inventoryStackSize,
    stackCandidates,
} from './inventoryStackPolicy'
import {
    validCondition,
    validInventory,
    validQuantity,
} from './inventoryValidation'
import {
    availableInventoryQuantity,
    reservedInventoryQuantity,
    watchInventoryReservationRelease,
} from './rewardReservations'

export type InventoryCosts = Partial<Record<ItemId, number>>

export function compactHerbInventory(inventory: InventoryItemInstance[]): void {
    allowHerbStacks(inventory)
    watchInventoryReservationRelease(inventory, () =>
        compactHerbInventory(inventory)
    )
    const plan: InventoryItemInstance[] = []
    for (const item of inventory) {
        if (
            !isHerbItemId(item.itemId) ||
            reservedInventoryQuantity(inventory, item.instanceId) > 0
        ) {
            plan.push({ ...item })
            continue
        }
        appendStack(plan, item, Infinity, inventory)
    }
    commit(inventory, plan)
}

export function countInventoryItem(
    inventory: readonly InventoryItemInstance[],
    itemId: ItemId
): number {
    return inventory.reduce(
        (total, item) =>
            total + (item.itemId === itemId ? itemQuantity(item) : 0),
        0
    )
}

export function canAddInventoryItems(
    inventory: readonly InventoryItemInstance[],
    items: readonly InventoryItemInstance[],
    capacity = INVENTORY_CAPACITY
): boolean {
    return planAddition(inventory, items, capacity) !== undefined
}

/** Either every unit fits, or no destination stack is changed. */
export function addInventoryItems(
    inventory: InventoryItemInstance[],
    items: readonly InventoryItemInstance[],
    capacity = INVENTORY_CAPACITY,
    destination: readonly InventoryItemInstance[] = inventory
): boolean {
    const plan = planAddition(inventory, items, capacity, destination)
    if (plan === undefined) {
        return false
    }
    commit(inventory, plan, items)
    return true
}

export function addInventoryItem(
    inventory: InventoryItemInstance[],
    item: InventoryItemInstance
): boolean {
    return addInventoryItems(inventory, [item])
}

export function consumeInventoryItems(
    inventory: InventoryItemInstance[],
    costs: InventoryCosts
): boolean {
    const plan = planConsumption(inventory, costs)
    if (plan === undefined) {
        return false
    }
    commit(inventory, plan)
    return true
}

export function canConsumeInventoryItems(
    inventory: readonly InventoryItemInstance[],
    costs: InventoryCosts
): boolean {
    return planConsumption(inventory, costs) !== undefined
}

/** Capacity is checked after consumption so crafting can reuse freed slots. */
export function craftInventoryItems(
    inventory: InventoryItemInstance[],
    costs: InventoryCosts,
    outputs: readonly InventoryItemInstance[]
): boolean {
    const consumed = planConsumption(inventory, costs)
    const plan =
        consumed === undefined
            ? undefined
            : planAddition(consumed, outputs, INVENTORY_CAPACITY, inventory)
    if (plan === undefined) {
        return false
    }
    commit(inventory, plan, outputs)
    return true
}

function planAddition(
    inventory: readonly InventoryItemInstance[],
    items: readonly InventoryItemInstance[],
    capacity: number,
    destination: readonly InventoryItemInstance[] = inventory
): InventoryItemInstance[] | undefined {
    if (
        !(capacity === Infinity || Number.isSafeInteger(capacity)) ||
        capacity < inventory.length ||
        !validInventory(inventory)
    ) {
        return undefined
    }
    const plan = inventory.map((item) => ({ ...item }))
    const ids = new Set(plan.map((item) => item.instanceId))
    for (const item of items) {
        if (
            !validQuantity(item) ||
            !validCondition(item) ||
            ids.has(item.instanceId)
        ) {
            return undefined
        }
        ids.add(item.instanceId)
        if (!appendStack(plan, item, capacity, destination)) {
            return undefined
        }
    }
    return plan
}

function appendStack(
    plan: InventoryItemInstance[],
    item: InventoryItemInstance,
    capacity: number,
    destination: readonly InventoryItemInstance[]
): boolean {
    const maxStack = inventoryStackSize(item.itemId, destination)
    let remaining = itemQuantity(item)
    if (maxStack > 1) {
        for (const existing of stackCandidates(
            plan,
            item,
            maxStack,
            destination
        )) {
            const amount = Math.min(
                remaining,
                maxStack - itemQuantity(existing)
            )
            setQuantity(existing, itemQuantity(existing) + amount)
            if (item.expiresAt !== undefined) {
                existing.expiresAt = Math.min(
                    existing.expiresAt ?? Infinity,
                    item.expiresAt
                )
            }
            remaining -= amount
            if (remaining === 0) {
                return true
            }
        }
    }
    const slots = Math.ceil(remaining / maxStack)
    if (plan.length + slots > capacity) {
        return false
    }
    for (let index = 0; index < slots; index += 1) {
        const quantity = Math.min(remaining, maxStack)
        const entry = {
            ...item,
            instanceId: index === 0 ? item.instanceId : '',
            quantity,
        }
        setQuantity(entry, quantity)
        plan.push(entry)
        remaining -= quantity
    }
    return true
}

function planConsumption(
    inventory: readonly InventoryItemInstance[],
    costs: InventoryCosts
): InventoryItemInstance[] | undefined {
    if (!validInventory(inventory)) {
        return undefined
    }
    const plan = inventory.map((item) => ({ ...item }))
    for (const [rawItemId, quantity] of Object.entries(costs)) {
        const itemId = rawItemId as ItemId
        if (
            !isConcreteItemId(itemId) ||
            !Number.isSafeInteger(quantity) ||
            quantity < 0 ||
            plan.reduce(
                (total, item) =>
                    total +
                    (item.itemId === itemId
                        ? Math.max(
                              0,
                              itemQuantity(item) -
                                  reservedInventoryQuantity(
                                      inventory,
                                      item.instanceId
                                  )
                          )
                        : 0),
                0
            ) < quantity
        ) {
            return undefined
        }
        consumeFromPlan(plan, itemId, quantity, inventory)
    }
    return plan
}

function consumeFromPlan(
    plan: InventoryItemInstance[],
    itemId: ItemId,
    quantity: number,
    original: readonly InventoryItemInstance[]
): void {
    let remaining = quantity
    for (let index = 0; index < plan.length && remaining > 0;) {
        const item = plan[index]
        if (item === undefined) {
            break
        }
        if (item.itemId !== itemId) {
            index += 1
            continue
        }
        const available = Math.min(
            itemQuantity(item),
            availableInventoryQuantity(original, item.instanceId)
        )
        const taken = Math.min(remaining, available)
        remaining -= taken
        if (taken === itemQuantity(item)) {
            plan.splice(index, 1)
        } else {
            setQuantity(item, itemQuantity(item) - taken)
            index += 1
        }
    }
}

function setQuantity(item: InventoryItemInstance, quantity: number): void {
    if (quantity === 1) {
        Reflect.deleteProperty(item, 'quantity')
    } else {
        item.quantity = quantity
    }
}

function commit(
    inventory: InventoryItemInstance[],
    plan: InventoryItemInstance[],
    inputs: readonly InventoryItemInstance[] = []
): void {
    const originals = new Map(
        [...inventory, ...inputs].map((item) => [item.instanceId, item])
    )
    const ids = new Set(plan.map((item) => item.instanceId))
    for (const item of plan) {
        if (item.instanceId !== '') {
            continue
        }
        let generated: InventoryItemInstance
        do {
            generated = createItemInstance(item.itemId)
        } while (ids.has(generated.instanceId))
        item.instanceId = generated.instanceId
        ids.add(item.instanceId)
    }
    const resolved = plan.map((item) => {
        const original = originals.get(item.instanceId)
        return original?.itemId === item.itemId &&
            original.expiresAt === item.expiresAt &&
            itemQuantity(original) === itemQuantity(item)
            ? original
            : item
    })
    inventory.splice(0, inventory.length, ...resolved)
}
