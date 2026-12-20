import {
    ITEM_DEFINITIONS,
    itemDurability,
    type ItemId,
} from '@my-game-ratata/contracts'

import type { CartographyNotice } from './cartographySurvey'
import type { GameCharacter } from './character'
import { type InventoryItemInstance, itemQuantity } from './inventoryItems'
import { reservedInventoryQuantity } from './rewardReservations'

export const cartographySupplies = {
    map_paper: { startingStock: 16, target: 32, replenishment: 4 },
    quill: { startingStock: 6, target: 12, replenishment: 2 },
    map_ink: { startingStock: 8, target: 16, replenishment: 4 },
} as const

export type CartographySupplyItemId = keyof typeof cartographySupplies

export function cartographySupplyPrice(
    itemId: CartographySupplyItemId
): number {
    const price = ITEM_DEFINITIONS[itemId].price
    if (price === undefined) {
        throw new Error(`Missing cartography supply price for ${itemId}`)
    }
    return price
}

export function isCartographySupply(
    itemId: ItemId
): itemId is CartographySupplyItemId {
    return Object.hasOwn(cartographySupplies, itemId)
}

export function isNewCartographySupply(item: InventoryItemInstance): boolean {
    return (
        isCartographySupply(item.itemId) &&
        itemDurability(item) === ITEM_DEFINITIONS[item.itemId].maxDurability
    )
}

export interface CartographySupplyCost {
    paper: number
    nibs: number
    /** Two ticks are one ordinary ink charge. */
    ink: number
}

type SupplyPlan =
    | { inventory: InventoryItemInstance[] }
    | { missing: ReadonlyMap<ItemId, number> }

export function planCartographySupplies(
    inventory: readonly InventoryItemInstance[],
    cost: CartographySupplyCost
): InventoryItemInstance[] | undefined {
    const result = evaluateSupplies(inventory, cost)
    return result !== undefined && 'inventory' in result
        ? result.inventory
        : undefined
}

export function prepareCartographyPayment(
    actor: GameCharacter,
    cost: CartographySupplyCost,
    notice: CartographyNotice
): InventoryItemInstance[] | undefined {
    const result = evaluateSupplies(actor.inventory, cost)
    if (result === undefined) {
        return undefined
    }
    if ('missing' in result) {
        reportMissingSupplies(actor, result.missing, notice)
        return undefined
    }
    return result.inventory
}

/** Create a bag plan without changing the supplies or any reserved item. */
function evaluateSupplies(
    inventory: readonly InventoryItemInstance[],
    cost: CartographySupplyCost
): SupplyPlan | undefined {
    const remaining = new Map<ItemId, number>([
        ['map_paper', cost.paper],
        ['quill', cost.nibs],
        ['map_ink', cost.ink],
    ])
    if (
        [...remaining.values()].some(
            (value) => !Number.isSafeInteger(value) || value < 0
        )
    ) {
        return undefined
    }

    const plan: InventoryItemInstance[] = []
    for (const item of inventory) {
        const cost = remaining.get(item.itemId) ?? 0
        if (cost === 0) {
            plan.push(item)
            continue
        }
        const reserved = reservedInventoryQuantity(inventory, item.instanceId)
        const isPaper = item.itemId === 'map_paper'
        const units = isPaper ? itemQuantity(item) : (itemDurability(item) ?? 0)
        const available = isPaper
            ? units - reserved
            : reserved === 0
              ? units
              : 0
        const used = Math.min(cost, available)
        if (used <= 0) {
            plan.push(item)
            continue
        }
        remaining.set(item.itemId, cost - used)
        const next = spentSupply(item, units - used)
        if (next !== undefined) {
            plan.push(next)
        }
    }
    return [...remaining.values()].some((value) => value > 0)
        ? { missing: remaining }
        : { inventory: plan }
}

const supplyListRu = new Intl.ListFormat('ru')
const supplyListEn = new Intl.ListFormat('en')

function reportMissingSupplies(
    actor: GameCharacter,
    missing: ReadonlyMap<ItemId, number>,
    notice: CartographyNotice
): void {
    const ru: string[] = []
    const en: string[] = []
    const paper = missing.get('map_paper') ?? 0
    const nibs = missing.get('quill') ?? 0
    const ink = missing.get('map_ink') ?? 0
    if (paper > 0) {
        ru.push(`бумаги (${paper === 1 ? '1 лист' : `${String(paper)} л.`})`)
        en.push(`paper (${String(paper)} ${paper === 1 ? 'sheet' : 'sheets'})`)
    }
    if (nibs > 0) {
        ru.push(`прочности пера (${String(nibs)} ед.)`)
        en.push(`quill durability (${String(nibs)})`)
    }
    if (ink > 0) {
        ru.push(`чернил (${String(ink)} ед.)`)
        en.push(`ink (${String(ink)})`)
    }
    notice(
        actor,
        `Для карты не хватает ${supplyListRu.format(ru)}.`,
        `The map needs more ${supplyListEn.format(en)}.`
    )
}

function spentSupply(
    item: InventoryItemInstance,
    remaining: number
): InventoryItemInstance | undefined {
    if (remaining === 0) {
        return undefined
    }
    if (item.itemId !== 'map_paper') {
        return { ...item, durability: remaining }
    }
    const next: InventoryItemInstance = { ...item, quantity: remaining }
    if (remaining === 1) {
        delete next.quantity
    }
    return next
}
