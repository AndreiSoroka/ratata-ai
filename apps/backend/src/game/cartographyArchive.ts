import {
    CARTOGRAPHER_ID,
    CARTOGRAPHY_SUPPLY_IDS,
    type CartographyNestorSnapshot,
    type CartographySupplyId,
    type WorldLocationDefinition,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import { planAssetSettlement } from './assetSettlement'
import {
    cartographerName,
    starterCartographyDocument,
} from './cartographyArchiveSeed'
import {
    createCartographyItem,
    emptyCartographyMap,
    type MapDocument,
    mergeCartographyMaps,
} from './cartographyDocument'
import { cartographySupplyPrice } from './cartographySupplies'
import type { GameCharacter } from './character'
import type { CityEconomyService, MarketResult } from './cityEconomy'
import { ok, reject } from './craftOrderState'
import type { InventoryItemInstance } from './inventory'
import { resetMartyrStreak } from './martyr'
import { availableInventoryQuantity } from './rewardReservations'
import type { WorldMaps } from './worldMaps'

type MapQuote = NonNullable<CartographyNestorSnapshot['quote']>
const dungeonRoomPrice = 1

function surfaceAreaPrice({ dangerLevel }: WorldLocationDefinition): number {
    return 3 + dangerLevel
}

function orderPrice(document: MapDocument): number {
    return (
        5 +
        (document.kind === 'surface'
            ? document.coverage
            : Math.ceil(document.coverage / 3))
    )
}

/** One archive and purchasing account for the current world, shared by every reader. */
export class CartographyArchive {
    private readonly maps = new Map<string, MapDocument>()
    private readonly areaPrices = new Map<string, number>()
    private readonly quotes = new WeakMap<GameCharacter, MapQuote>()
    /** Sold physical sheets are held by the archive. Copies draw on the archive's knowledge. */
    private readonly acquisitions: InventoryItemInstance[] = []
    private readonly budget = { gold: 0 }

    public constructor(
        private readonly world: WorldMaps | undefined,
        private readonly economy: CityEconomyService
    ) {
        if (world === undefined) {
            return
        }
        for (const location of world.surfaceLocations) {
            this.areaPrices.set(location.id, surfaceAreaPrice(location))
        }
        const starter = starterCartographyDocument(world)
        this.maps.set(starter.key, starter)
        const initiallyKnown = new Set(starter.areas.map(({ id }) => id))
        this.budget.gold =
            [...this.areaPrices].reduce(
                (total, [id, price]) =>
                    total + (initiallyKnown.has(id) ? 0 : price),
                0
            ) +
            world.dungeons.reduce(
                (total, { id }) =>
                    total +
                    world.cartographyRooms(id).length * dungeonRoomPrice,
                0
            )
    }

    public view(actor: GameCharacter, now: number): CartographyNestorSnapshot {
        const market = this.economy.snapshot(actor.locationId, now)
        const quote = this.quotes.get(actor)
        return {
            supplies: CARTOGRAPHY_SUPPLY_IDS.map((itemId) => ({
                itemId,
                stock:
                    market?.rows.find((row) => row.itemId === itemId)?.stock ??
                    0,
                price: cartographySupplyPrice(itemId),
            })),
            offerMaps: [...this.maps.values()]
                .filter(({ coverage }) => coverage > 0)
                .map((document) => ({
                    key: document.key,
                    name: document.name,
                    coverage: document.coverage,
                    price: orderPrice(document),
                })),
            orders: this.economy.customerOrders.prepared.snapshot(
                actor.id,
                CARTOGRAPHER_ID
            ),
            ...(quote !== undefined &&
            this.ownedMap(actor, quote.mapId) !== undefined
                ? { quote }
                : {}),
        }
    }

    public clearQuote(actor: GameCharacter): void {
        this.quotes.delete(actor)
    }

    public quote(actor: GameCharacter, mapId: string): MarketResult {
        this.clearQuote(actor)
        const document = this.ownedMap(actor, mapId)
        if (document === undefined) {
            return reject('cartography.mapMissing')
        }
        this.quotes.set(actor, this.evaluate(document, mapId))
        return ok()
    }

    public sell(
        actor: GameCharacter,
        wallet: PlayerAdventure,
        mapId: string,
        quoteRevision: string,
        expectedTotal: number
    ): MarketResult {
        const document = this.ownedMap(actor, mapId)
        if (document === undefined) {
            this.clearQuote(actor)
            return reject('cartography.mapMissing')
        }
        const previous = this.quotes.get(actor)
        const quote = this.evaluate(document, mapId)
        this.quotes.set(actor, quote)
        if (
            previous?.mapId !== mapId ||
            previous.revision !== quoteRevision ||
            quote.revision !== quoteRevision ||
            quote.total !== expectedTotal
        ) {
            return reject('trade.priceChanged')
        }
        if (quote.total === 0) {
            return reject('cartography.noNewKnowledge')
        }
        const old =
            this.maps.get(document.key) ??
            emptyCartographyMap(
                document.epoch,
                document.key,
                document.kind,
                document.name,
                cartographerName
            )
        const archive = {
            ...mergeCartographyMaps(old, document),
            revision: old.revision + 1,
        }
        const transfer = planAssetSettlement({
            items: [
                {
                    from: actor.inventory,
                    to: this.acquisitions,
                    items: [{ instanceId: mapId, quantity: 1 }],
                    capacity: Infinity,
                },
            ],
            gold: [{ from: this.budget, to: wallet, amount: quote.total }],
        })
        if (transfer?.commit() !== true) {
            return reject('trade.unavailable')
        }
        this.maps.set(document.key, archive)
        resetMartyrStreak(actor)
        this.clearQuote(actor)
        return ok()
    }

    public place(
        actor: GameCharacter,
        nestor: GameCharacter,
        wallet: PlayerAdventure,
        key: string,
        expectedTotal: number,
        now: number
    ): MarketResult {
        const document = this.maps.get(key)
        if (document === undefined || document.coverage === 0) {
            return reject('order.unsupported')
        }
        if (expectedTotal !== orderPrice(document)) {
            return reject('trade.priceChanged')
        }
        const copy = structuredClone({ ...document, revision: 0 })
        return this.economy.customerOrders.prepared.place(
            actor,
            nestor,
            wallet,
            'cartographic_map',
            expectedTotal,
            now,
            {
                name: copy.name,
                coverage: copy.coverage,
                durationMs: 3_000 + copy.coverage * 300,
                produce: (startedAt) => {
                    const result = this.economy.consumeCartographyMaterials(
                        nestor.locationId,
                        {
                            paper: 1,
                            nibs: copy.coverage,
                            ink: copy.coverage * 2,
                        },
                        startedAt
                    )
                    return 'waiting' in result
                        ? result
                        : { output: createCartographyItem(copy) }
                },
            }
        )
    }

    public claim(
        actor: GameCharacter,
        nestor: GameCharacter,
        wallet: PlayerAdventure,
        orderId: string,
        expectedRemaining: number,
        now: number
    ): MarketResult {
        return this.economy.customerOrders.prepared.claim(
            actor,
            wallet,
            nestor.id,
            orderId,
            expectedRemaining,
            now
        )
    }

    public buy(
        actor: GameCharacter,
        wallet: PlayerAdventure,
        itemId: CartographySupplyId,
        quantity: number,
        expectedTotal: number,
        now: number
    ): MarketResult {
        return this.economy.trade(
            actor,
            wallet,
            {
                type: 'market_trade',
                npcId: CARTOGRAPHER_ID,
                side: 'buy',
                itemId,
                quantity,
                expectedTotal,
                requestId: 'cartography-supplies',
            },
            now
        )
    }

    private ownedMap(
        actor: GameCharacter,
        mapId: string
    ): MapDocument | undefined {
        const document = actor.inventory.find(
            ({ instanceId }) => instanceId === mapId
        )?.mapDocument
        return document !== undefined &&
            document.epoch === this.world?.epoch &&
            availableInventoryQuantity(actor.inventory, mapId) === 1
            ? document
            : undefined
    }

    private evaluate(document: MapDocument, mapId: string): MapQuote {
        const known = this.maps.get(document.key)
        const knownAreas = new Set(known?.areas.map(({ id }) => id))
        const areas = document.areas.filter(({ id }) => !knownAreas.has(id))
        const rooms = document.floors.reduce((total, floor) => {
            const knownFloor = known?.floors.find(({ id }) => id === floor.id)
            const knownRooms = new Set(knownFloor?.rooms.map(({ id }) => id))
            return (
                total +
                floor.rooms.filter(({ id }) => !knownRooms.has(id)).length
            )
        }, 0)
        return {
            mapId,
            revision: `${String(document.revision)}:${String(known?.revision ?? 0)}`,
            newCount: areas.length + rooms,
            total:
                areas.reduce(
                    (total, { id }) => total + (this.areaPrices.get(id) ?? 0),
                    0
                ) +
                rooms * dungeonRoomPrice,
            coverage: document.coverage,
        }
    }
}
