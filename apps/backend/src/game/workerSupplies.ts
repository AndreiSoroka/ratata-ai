import {
    CENTER_LOCATION_ID,
    HERBALIST_MERCHANT_ID,
    type MarketRow,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import { resolveAdventureNpc } from './adventureNpc'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import type { NavigationService } from './navigation'
import type { GameRoom } from './room'
import { handOverMedicinalHerbs } from './workerHerbDelivery'
import type { WorkerProductionCheck } from './workerRequestData'

export const supplyMerchantId = 'npc_merchant_1'
export const fieldSupplyItems = {
    lumberjack: ['wood', 'brushwood', 'food'],
    miner: ['stone', 'iron_ore'],
} as const
export type FieldSupplierJob = keyof typeof fieldSupplyItems
export type FieldWorkMaterial = 'wood' | 'stone' | 'iron_ore'

export interface FieldSupplyDemand {
    cityId: string
    material: FieldWorkMaterial | undefined
    prefersAppleTrees?: boolean
}

export function fieldSupplyDemand(
    actor: GameCharacter,
    room: GameRoom,
    job: FieldSupplierJob,
    now: number
): FieldSupplyDemand | undefined {
    const cityId =
        WORLD_LOCATION_DEFINITIONS.find((location) =>
            actor.tags.has(`worker.city.${location.id}`)
        )?.id ?? CENTER_LOCATION_ID
    const rows = room.adventureForWorkers().economy.snapshot(cityId, now)?.rows
    const material = fieldSupplyItems[job][0]
    const stock = rows?.find((row) => row.itemId === material)
    if (stock === undefined) {
        return undefined
    }
    if (stock.stock < Math.ceil(stock.capacity * 0.8)) {
        return {
            cityId,
            material,
            prefersAppleTrees: job === 'lumberjack' && needsApples(rows),
        }
    }
    const ore = rows?.find((row) => row.itemId === 'iron_ore')
    return {
        cityId,
        material: job === 'miner' && ore?.stock === 0 ? 'iron_ore' : undefined,
    }
}

function needsApples(rows: readonly MarketRow[] | undefined): boolean {
    const apples = rows?.find((row) => row.itemId === 'food')
    return apples !== undefined && apples.stock < apples.target
}

export function createWorkerDelivery(
    economy: () => CityEconomyService,
    allowed: WorkerProductionCheck
) {
    return (
        actor: GameCharacter,
        merchant: GameCharacter | undefined,
        navigation: NavigationService,
        now: number,
        stoneOnly = false
    ) => {
        if (
            !allowed(
                actor,
                stoneOnly ? 'worker_fallback_stone_delivery' : 'worker_delivery'
            )
        ) {
            return {
                accepted: false,
                error: 'Работа приостановлена до завершения обращения за помощью.',
                events: [],
            }
        }
        return !stoneOnly && merchant?.id === HERBALIST_MERCHANT_ID
            ? handOverMedicinalHerbs(actor, merchant, navigation, now)
            : deliverFieldSupplies(
                  economy(),
                  actor,
                  merchant,
                  navigation,
                  now,
                  stoneOnly
              )
    }
}

function deliverFieldSupplies(
    economy: CityEconomyService,
    actor: GameCharacter,
    merchant: GameCharacter | undefined,
    navigation: NavigationService,
    now: number,
    stoneOnly: boolean
): AdventureActionResult {
    const job = supplierJob(actor)
    if (
        job === undefined ||
        (stoneOnly && job !== 'miner') ||
        !actor.tags.has(`worker.city.${actor.locationId}`) ||
        merchant === undefined ||
        resolveAdventureNpc(
            actor,
            supplyMerchantId,
            [merchant],
            now,
            navigation
        ) === undefined
    ) {
        return {
            accepted: false,
            error: 'Для сдачи припасов нужен живой городской торговец рядом.',
            events: [],
        }
    }
    const accepted = stoneOnly
        ? economy.depositWorkerStone(actor.locationId, actor.inventory, now)
        : economy.depositSupplies(actor, job, now)
    return {
        accepted,
        error: accepted ? null : 'Нет припасов для городского склада.',
        events: [],
    }
}

function supplierJob(actor: GameCharacter): FieldSupplierJob | undefined {
    return actor.tags.has('worker.lumberjack')
        ? 'lumberjack'
        : actor.tags.has('worker.miner')
          ? 'miner'
          : undefined
}
