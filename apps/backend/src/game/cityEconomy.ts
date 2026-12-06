import { CustomerOrders } from './customerOrders'
import { resetMartyrStreak } from './martyr'
import { ProductionWorkOrders } from './productionWorkOrders'
export { artisanRecipes } from './productionWorkOrders'
import {
    CITY_COMMODITIES,
    type CityState,
    type CitySupplyJob,
    depositStockSupplies,
    periodMs,
    recordWarehouseDelivery,
    replenishStock,
    takeQuantity,
    transferQuantity,
} from './cityEconomyStock'
export { CITY_COMMODITIES } from './cityEconomyStock'
import {
    type AdventureRecipe,
    type AdventureRecipeId,
    type MarketClientMessage,
    type MarketSnapshot,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import {
    marketCapacity,
    marketTradeRefusal,
    prepareTrade,
    rejected,
} from './cityMarketRules'
import { cityMarketSnapshot, spoilCityStock } from './cityMarketStock'
import { cityWarehouseAccess } from './cityWarehouse'
import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
    type InventoryCosts,
    type InventoryItemInstance,
} from './inventory'
import { QuestFunding } from './questFunding'

export interface MarketResult {
    accepted: boolean
    error: string | null
    errorMessage?: import('@my-game-ratata/contracts').LocalizedMessage
}

const periodicCommodities = CITY_COMMODITIES.filter(
    (definition) =>
        definition.consumption > 0 || definition.replenishment !== undefined
)

/** Session-owned warehouses of real items; snapshots and quotes never mutate stock. */
export class CityEconomyService {
    private readonly cities = new Map<string, CityState>()
    private readonly warehouse = cityWarehouseAccess((id) =>
        this.cities.get(id)
    )
    public readonly depositWarehouseMaterials = this.warehouse.depositMaterials
    public readonly warehouseHasMaterials = this.warehouse.hasMaterials
    public readonly consumeWarehouseMaterials = (
        cityId: string,
        costs: InventoryCosts,
        now: number,
        reserve?: InventoryCosts
    ): boolean => {
        this.freshCity(cityId)
        return this.warehouse.consumeMaterials(cityId, costs, now, reserve)
    }
    public readonly recordQuestDelivery = this.warehouse.recordDelivery
    public readonly stoneDeliverySpace = this.warehouse.stoneSpace
    public readonly depositWorkerStone = this.warehouse.depositStone

    public depositHerbs(actor: GameCharacter, now: number): void {
        this.depositSupplies(actor, 'herbalist', now)
    }

    public depositSupplies(
        actor: GameCharacter,
        supplier: CitySupplyJob,
        now: number
    ): boolean {
        const city = this.cities.get(actor.locationId)
        return (
            city !== undefined &&
            depositStockSupplies(actor.inventory, city, supplier, now)
        )
    }

    public questInventory(cityId: string): InventoryItemInstance[] | undefined {
        return this.cities.get(cityId)?.inventory
    }

    public readonly customerOrders = new CustomerOrders(
        (id) => this.freshCity(id),
        (id, now) => this.snapshot(id, now),
        () => this.realNow()
    )
    private readonly workOrders = new ProductionWorkOrders(
        (id) => this.freshCity(id),
        (id, now) => this.snapshot(id, now),
        this.customerOrders,
        this.consumeWarehouseMaterials
    )
    public readonly bakery = this.workOrders.bakery

    public constructor(
        now = Date.now(),
        cityIds: readonly string[] = WORLD_LOCATION_DEFINITIONS.filter(
            (location) => location.biome === 'city'
        ).map((location) => location.id),
        private readonly questFunding = new QuestFunding(cityIds),
        private readonly realNow = Date.now
    ) {
        for (const cityId of cityIds) {
            const inventory: InventoryItemInstance[] = []
            for (const row of CITY_COMMODITIES) {
                const quantity = row.startingStock ?? Math.floor(row.target / 2)
                if (quantity > 0) {
                    addInventoryItems(
                        inventory,
                        [createItemInstance(row.itemId, quantity)],
                        Infinity
                    )
                }
            }
            this.cities.set(cityId, {
                inventory,
                lastConsumptionAt: new Map(
                    CITY_COMMODITIES.map((row) => [row.itemId, now])
                ),
                lastDeliveryAt: new Map(
                    CITY_COMMODITIES.filter(
                        (row) => row.replenishment !== undefined
                    ).map((row) => [row.itemId, now])
                ),
                revision: 0,
                history: [],
            })
        }
    }

    public update(now: number): void {
        this.customerOrders.update(now)
        const realNow = this.realNow()
        for (const city of this.cities.values()) {
            spoilCityStock(city, realNow)
            for (const definition of periodicCommodities) {
                replenishStock(city, definition, now)
                if (definition.consumption === 0) {
                    continue
                }
                const interval = periodMs / definition.consumption
                const previous =
                    city.lastConsumptionAt.get(definition.itemId) ?? now
                const intervals = Math.floor((now - previous) / interval)
                if (intervals <= 0) {
                    continue
                }
                const count = Math.min(
                    countInventoryItem(city.inventory, definition.itemId),
                    intervals
                )
                if (count > 0) {
                    takeQuantity(city.inventory, definition.itemId, count)
                    for (let index = 1; index <= count; index += 1) {
                        const at = previous + index * interval
                        if (at > now - periodMs) {
                            city.history.push({
                                at,
                                itemId: definition.itemId,
                                quantity: 1,
                                kind: 'consumption',
                            })
                        }
                    }
                    city.revision += 1
                }
                city.lastConsumptionAt.set(
                    definition.itemId,
                    previous + intervals * interval
                )
            }
            city.history = city.history.filter(
                (event) => event.at > now - periodMs
            )
        }
    }

    public updateFoodSpoilage(): void {
        const realNow = this.realNow()
        for (const city of this.cities.values()) {
            spoilCityStock(city, realNow)
        }
        this.customerOrders.spoilReservedOutputs()
    }

    private freshCity(id: string): CityState | undefined {
        const city = this.cities.get(id)
        if (city !== undefined) {
            spoilCityStock(city, this.realNow())
        }
        return city
    }

    public snapshot(cityId: string, now: number): MarketSnapshot | undefined {
        const city = this.cities.get(cityId)
        return city === undefined
            ? undefined
            : cityMarketSnapshot(city, cityId, now, this.realNow())
    }

    public trade(
        actor: GameCharacter,
        wallet: PlayerAdventure,
        message: Extract<MarketClientMessage, { type: 'market_trade' }>,
        now: number
    ): MarketResult {
        const refusal = marketTradeRefusal(actor, message.itemId, now)
        if (refusal !== undefined) {
            return rejected(refusal)
        }
        const city = this.freshCity(actor.locationId)
        const row = this.snapshot(actor.locationId, now)?.rows.find(
            (candidate) => candidate.itemId === message.itemId
        )
        if (city === undefined || row === undefined) {
            return rejected('trade.noMarket')
        }
        const plan = prepareTrade(
            wallet,
            message,
            row,
            this.questFunding,
            actor.locationId
        )
        if (typeof plan === 'string') {
            return rejected(plan)
        }
        const buying = message.side === 'buy'
        const source = buying ? city.inventory : actor.inventory
        const destination = buying ? actor.inventory : city.inventory
        if (
            !transferQuantity(
                source,
                destination,
                message.itemId,
                message.quantity,
                marketCapacity(message.side)
            )
        ) {
            return rejected(buying ? 'trade.bagFull' : 'trade.itemMissing')
        }
        resetMartyrStreak(actor)
        wallet.gold += buying ? -plan.total : plan.total
        plan.creditTax()
        if (buying) {
            city.revision += 1
        } else {
            recordWarehouseDelivery(city, message.itemId, message.quantity, now)
        }
        return { accepted: true, error: null }
    }

    public recordCraftOutput(
        actor: GameCharacter,
        recipeId: AdventureRecipeId,
        instanceId: string
    ): void {
        this.workOrders.recordCraftOutput(actor, recipeId, instanceId)
    }
    public startNextWork(
        actor: GameCharacter,
        now: number
    ): AdventureRecipeId | undefined {
        return this.workOrders.startNext(actor, now)
    }
    public hasWorkOrder(actorId: string): boolean {
        return this.workOrders.has(actorId)
    }
    public forgetActor(actorId: string, now: number): void {
        this.workOrders.forget(actorId)
        this.customerOrders.retireArtisan(actorId, now)
    }
    public reconcileWorkOrder(actor: GameCharacter): void {
        this.workOrders.reconcile(actor)
    }
    public startWorkOrder(
        actor: GameCharacter,
        recipe: AdventureRecipe,
        now: number
    ): boolean {
        return this.workOrders.start(actor, recipe, now)
    }
    public completeWorkOrder(actor: GameCharacter, now: number): boolean {
        return this.workOrders.complete(actor, now)
    }
}
