import { CustomerOrders } from './customerOrders'
import { ProductionWorkOrders } from './productionWorkOrders'
export { artisanRecipes } from './productionWorkOrders'
import {
    CITY_COMMODITIES,
    type CityState,
    type CitySupplyJob,
    depositStockSupplies,
} from './cityEconomyStock'
export { CITY_COMMODITIES } from './cityEconomyStock'
import {
    type AdventureRecipe,
    type AdventureRecipeId,
    type GameEventPayload,
    isEdibleItem,
    type MarketClientMessage,
    type MarketItemId,
    type MarketSnapshot,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { residentFoodPortions } from './cityFoodStock'
import { marketTradeRefusal, rejected, tradeCityStock } from './cityMarketRules'
import {
    cityMarketSnapshot,
    spoilCityStock,
    updateCityStock,
} from './cityMarketStock'
import {
    feedCityResidents,
    isHungryCityResident,
    rescueCityResident,
} from './cityResidentMeals'
import { cityWarehouseAccess } from './cityWarehouse'
import { spoilInventoryInPlace } from './foodSpoilage'
import {
    addInventoryItems,
    createItemInstance,
    type InventoryItemInstance,
} from './inventory'
import { QuestFunding } from './questFunding'

export interface MarketResult {
    accepted: boolean
    error: string | null
    errorMessage?: import('@my-game-ratata/contracts').LocalizedMessage
}

/** Session-owned warehouses of real items; snapshots and quotes never mutate stock. */
export class CityEconomyService {
    private readonly cities = new Map<string, CityState>()
    private readonly warehouse = cityWarehouseAccess((id) => this.freshCity(id))
    public readonly depositWarehouseMaterials = (
        cityId: string,
        source: InventoryItemInstance[],
        itemId: MarketItemId,
        now: number
    ): boolean => {
        if (isEdibleItem(itemId)) {
            spoilInventoryInPlace(source, this.realNow())
        }
        return this.warehouse.depositMaterials(cityId, source, itemId, now)
    }
    public readonly warehouseHasMaterials = this.warehouse.hasMaterials
    public readonly consumeWarehouseMaterials = this.warehouse.consumeMaterials
    public readonly consumeCartographyMaterials =
        this.warehouse.consumeCartographyMaterials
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
        const city = this.freshCity(actor.locationId)
        if (city === undefined) {
            return false
        }
        spoilInventoryInPlace(actor.inventory, this.realNow())
        return depositStockSupplies(actor.inventory, city, supplier, now)
    }

    public questInventory(cityId: string): InventoryItemInstance[] | undefined {
        return this.freshCity(cityId)?.inventory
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
        const creationTime = this.realNow()
        for (const cityId of cityIds) {
            const inventory: InventoryItemInstance[] = []
            for (const row of CITY_COMMODITIES) {
                const quantity = row.startingStock ?? Math.floor(row.target / 2)
                if (quantity > 0) {
                    addInventoryItems(
                        inventory,
                        [
                            createItemInstance(
                                row.itemId,
                                quantity,
                                creationTime
                            ),
                        ],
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
            updateCityStock(city, now, realNow)
        }
    }

    public updateFoodSpoilage(): void {
        const realNow = this.realNow()
        for (const city of this.cities.values()) {
            spoilCityStock(city, realNow)
        }
        this.customerOrders.spoilReservedOutputs()
    }

    public feedResidents(
        characters: Iterable<GameCharacter>,
        now: number
    ): GameEventPayload[] {
        const byCity = new Map<string, GameCharacter[]>()
        for (const actor of characters) {
            if (
                !this.cities.has(actor.locationId) ||
                !isHungryCityResident(actor, now)
            ) {
                continue
            }
            const residents = byCity.get(actor.locationId) ?? []
            residents.push(actor)
            byCity.set(actor.locationId, residents)
        }
        const realNow = this.realNow()
        return [...byCity].flatMap(([cityId, residents]) => {
            const city = this.freshCity(cityId, realNow)
            return city === undefined
                ? []
                : feedCityResidents(city, residents, now, realNow)
        })
    }

    public hasResidentFood(cityId: string): boolean {
        return this.residentFoodPortions(cityId) > 0
    }

    public residentFoodPortions(cityId: string): number {
        const city = this.cities.get(cityId)
        return city === undefined
            ? 0
            : residentFoodPortions(city.inventory, this.realNow())
    }

    public feedResidentBeforeStarvation(
        actor: GameCharacter,
        now: number
    ): GameEventPayload[] {
        const realNow = this.realNow()
        const city = this.freshCity(actor.locationId, realNow)
        return city === undefined
            ? []
            : rescueCityResident(city, actor, now, realNow)
    }

    private freshCity(
        id: string,
        realNow = this.realNow()
    ): CityState | undefined {
        const city = this.cities.get(id)
        if (city !== undefined) {
            spoilCityStock(city, realNow)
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
        if (message.itemId === 'spoiled_food') {
            return rejected('trade.spoiledFood')
        }
        const realNow = this.realNow()
        const city = this.freshCity(actor.locationId, realNow)
        const row =
            city === undefined
                ? undefined
                : cityMarketSnapshot(
                      city,
                      actor.locationId,
                      now,
                      realNow
                  ).rows.find(
                      (candidate) => candidate.itemId === message.itemId
                  )
        if (city === undefined || row === undefined) {
            return rejected('trade.noMarket')
        }
        return tradeCityStock({
            actor,
            wallet,
            message,
            city,
            row,
            funding: this.questFunding,
            now,
            realNow,
        })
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
