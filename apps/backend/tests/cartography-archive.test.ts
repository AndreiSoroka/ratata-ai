import {
    CARTOGRAPHER_ID,
    CENTER_LOCATION_ID,
    INVENTORY_CAPACITY,
} from '@my-game-ratata/contracts'
import { beforeAll, expect, it } from 'vitest'

import { createAdventureState } from '../src/game/adventureState'
import { CartographyArchive } from '../src/game/cartographyArchive'
import {
    createCartographyItem,
    emptyCartographyMap,
} from '../src/game/cartographyDocument'
import {
    evaluateCartographySupplies,
    isCartographySupply,
} from '../src/game/cartographySupplies'
import { GameCharacter } from '../src/game/character'
import { CityEconomyService } from '../src/game/cityEconomy'
import {
    createItemInstance,
    type InventoryItemInstance,
} from '../src/game/inventory'
import { RewardReservations } from '../src/game/rewardReservations'
import { WorldMaps } from '../src/game/worldMaps'

let world: WorldMaps
beforeAll(() => {
    world = new WorldMaps({ seed: 'cartography-archive-test' })
})

function character(id: string) {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: id === CARTOGRAPHER_ID ? 'scripted' : 'network_player',
        faction: 'peaceful',
        spawnPosition: { x: 24, y: 24 },
    })
}

function fixture() {
    const economy = new CityEconomyService(0)
    const archive = new CartographyArchive(world, economy)
    const player = character('cartographer')
    const other = character('explorer')
    const nestor = character(CARTOGRAPHER_ID)
    const wallet = { ...createAdventureState(), gold: 100 }
    return { economy, archive, player, other, nestor, wallet }
}

function surveyedEdge() {
    const location = world.surfaceLocations.find(
        ({ dangerLevel }) => dangerLevel === 4
    )
    if (location === undefined) {
        throw new Error('Missing fixture location')
    }
    const drawing = world.cartographySurface(location.id)?.drawing
    if (drawing === undefined) {
        throw new Error('Missing fixture cartography')
    }
    return createCartographyItem({
        ...emptyCartographyMap(
            world.epoch,
            'surface',
            'surface',
            world.regionName,
            'Путник'
        ),
        areas: [
            {
                id: location.id,
                name: location.name,
                column: location.column,
                row: location.row,
                drawing,
            },
        ],
        coverage: 1,
        revision: 1,
    })
}

function replaceWarehouseSupplies(
    economy: CityEconomyService,
    ...supplies: InventoryItemInstance[]
) {
    const inventory = economy.questInventory(CENTER_LOCATION_ID)
    if (inventory === undefined) {
        throw new Error('Missing fixture warehouse')
    }
    inventory.splice(
        0,
        inventory.length,
        ...inventory.filter(({ itemId }) => !isCartographySupply(itemId)),
        ...supplies
    )
    return inventory
}

it('pays once for duplicate discoveries and invalidates the concurrent quote', () => {
    const { archive, player, other, wallet } = fixture()
    const first = surveyedEdge()
    const second = surveyedEdge()
    player.inventory.push(first)
    other.inventory.push(second)
    expect(archive.view(player, 0).offerMaps).toEqual([
        { key: 'surface', name: world.regionName, coverage: 3, price: 8 },
    ])
    expect(archive.quote(player, first.instanceId).accepted).toBe(true)
    expect(archive.quote(other, second.instanceId).accepted).toBe(true)
    const quote = archive.view(player, 0).quote
    const duplicate = archive.view(other, 0).quote
    expect(quote).toMatchObject({ newCount: 1, total: 7 })
    expect(duplicate).toMatchObject({ newCount: 1, total: 7 })
    expect(
        archive.sell(player, wallet, first.instanceId, quote?.revision ?? '', 7)
            .accepted
    ).toBe(true)
    expect(wallet.gold).toBe(107)
    expect(player.inventory).toHaveLength(0)
    expect(
        archive.sell(
            other,
            wallet,
            second.instanceId,
            duplicate?.revision ?? '',
            7
        ).accepted
    ).toBe(false)
    expect(archive.view(other, 0).quote).toMatchObject({
        newCount: 0,
        total: 0,
    })
    expect(wallet.gold).toBe(107)
    expect(other.inventory).toEqual([second])
})

it('charges a deposit, reserves stock, and hands over only the ordered archive revision', () => {
    const { archive, economy, nestor, other, player, wallet } = fixture()
    expect(
        archive.place(player, nestor, wallet, 'surface', 8, 0).accepted
    ).toBe(true)
    expect(
        archive.place(player, nestor, wallet, 'surface', 8, 0).accepted
    ).toBe(false)
    expect(wallet.gold).toBe(96)
    const order = archive.view(player, 0).orders[0]
    if (order?.readyAt === undefined) {
        throw new Error(
            'Expected the preparation to start with stock available'
        )
    }
    expect(archive.view(other, 0).orders).toHaveLength(0)
    const sheet = surveyedEdge()
    other.inventory.push(sheet)
    archive.quote(other, sheet.instanceId)
    const quote = archive.view(other, 0).quote
    expect(
        archive.sell(
            other,
            createAdventureState(),
            sheet.instanceId,
            quote?.revision ?? '',
            7
        ).accepted
    ).toBe(true)
    expect(archive.view(player, 0).offerMaps[0]?.coverage).toBe(4)
    expect(
        archive.claim(player, nestor, wallet, order.id, 4, order.readyAt - 1)
            .accepted
    ).toBe(false)
    economy.update(order.readyAt)
    player.inventory = Array.from({ length: INVENTORY_CAPACITY }, () =>
        createItemInstance('stone')
    )
    expect(
        archive.claim(player, nestor, wallet, order.id, 4, order.readyAt)
            .accepted
    ).toBe(false)
    expect(wallet.gold).toBe(96)
    player.inventory.pop()
    expect(
        archive.claim(player, nestor, wallet, order.id, 4, order.readyAt)
            .accepted
    ).toBe(true)
    expect(wallet.gold).toBe(92)
    expect(player.inventory.at(-1)?.mapDocument).toMatchObject({
        coverage: 3,
        revision: 0,
    })
    expect(
        archive.claim(player, nestor, wallet, order.id, 4, order.readyAt)
            .accepted
    ).toBe(false)
    const stock = economy.snapshot(CENTER_LOCATION_ID, order.readyAt)?.rows
    expect(stock?.find(({ itemId }) => itemId === 'map_paper')?.stock).toBe(15)
    expect(stock?.find(({ itemId }) => itemId === 'quill')?.stock).toBe(5)
    expect(economy.questInventory(CENTER_LOCATION_ID)).toContainEqual(
        expect.objectContaining({ itemId: 'quill', durability: 57 })
    )
    expect(
        archive.buy(player, wallet, 'map_ink', 1, 3, order.readyAt).accepted
    ).toBe(false)
    player.inventory.pop()
    expect(
        archive.buy(player, wallet, 'map_ink', 1, 3, order.readyAt).accepted
    ).toBe(true)
    expect(player.inventory.at(-1)).toMatchObject({
        itemId: 'map_ink',
        durability: 40,
    })
})

it('charges only free supply units and preserves half ink charges', () => {
    const { player, wallet } = fixture()
    const paper = createItemInstance('map_paper', 2)
    const quill = createItemInstance('quill')
    const ink = { ...createItemInstance('map_ink'), durability: 1 }
    player.inventory.push(paper, quill, ink)
    const reserves = new RewardReservations()
    expect(
        reserves.reserve(
            'promise',
            { inventory: player.inventory, wallet },
            0,
            [{ instanceId: paper.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    expect(
        evaluateCartographySupplies(player.inventory, {
            paper: 2,
            nibs: 1,
            ink: 1,
        })
    ).toEqual({
        missing: new Map([
            ['map_paper', 1],
            ['quill', 0],
            ['map_ink', 0],
        ]),
    })
    expect(
        evaluateCartographySupplies(player.inventory, {
            paper: 1,
            nibs: 1,
            ink: 2,
        })
    ).toEqual({
        missing: new Map([
            ['map_paper', 0],
            ['quill', 0],
            ['map_ink', 1],
        ]),
    })
    expect(
        evaluateCartographySupplies(player.inventory, {
            paper: 1,
            nibs: 1,
            ink: 1,
        })
    ).toEqual({
        inventory: [
            { instanceId: paper.instanceId, itemId: 'map_paper' },
            { ...quill, durability: 59 },
        ],
    })
    expect(player.inventory).toEqual([paper, quill, ink])
})

it('waits for new stock before preparing copies', () => {
    const { archive, economy, nestor, other, player, wallet } = fixture()
    expect(archive.buy(other, wallet, 'map_paper', 16, 32, 0).accepted).toBe(
        true
    )
    expect(
        archive.place(player, nestor, wallet, 'surface', 8, 0).accepted
    ).toBe(true)
    const waiting = archive.view(player, 0).orders[0]
    expect(waiting?.readyAt).toBeUndefined()
    expect(waiting?.waiting).toEqual({
        reason: 'missing_supplies',
        missing: [{ itemId: 'map_paper', quantity: 1 }],
    })
    economy.update(600_000)
    economy.update(600_001)
    const started = archive.view(player, 600_001).orders[0]
    expect(started?.readyAt).toBe(603_901)
    expect(started?.waiting).toBeUndefined()
})

it('explains the remaining shortages without spending any supplies while waiting', () => {
    const { archive, economy, nestor, player, wallet } = fixture()
    const paper = createItemInstance('map_paper')
    const inventory = replaceWarehouseSupplies(
        economy,
        paper,
        { ...createItemInstance('quill'), durability: 2 },
        { ...createItemInstance('map_ink'), durability: 5 }
    )
    const reserves = new RewardReservations()
    expect(
        reserves.reserve(
            'promised-paper',
            { inventory, wallet: createAdventureState() },
            0,
            [{ instanceId: paper.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    const before = structuredClone(inventory)
    expect(
        archive.place(player, nestor, wallet, 'surface', 8, 0).accepted
    ).toBe(true)
    const waiting = archive.view(player, 0).orders[0]?.waiting
    expect(waiting).toEqual({
        reason: 'missing_supplies',
        missing: [
            { itemId: 'map_paper', quantity: 1 },
            { itemId: 'quill', quantity: 1 },
            { itemId: 'map_ink', quantity: 1 },
        ],
    })
    expect(inventory).toEqual(before)
})

it('reports queueing and a temporary absence before preparing the next copy', () => {
    const { archive, economy, nestor, other, player, wallet } = fixture()
    const otherWallet = { ...createAdventureState(), gold: 100 }
    expect(
        archive.place(player, nestor, wallet, 'surface', 8, 0).accepted
    ).toBe(true)
    expect(
        archive.place(other, nestor, otherWallet, 'surface', 8, 1).accepted
    ).toBe(true)
    const orders = archive.view(player, 1).orders
    const first = orders[0]
    if (first?.readyAt === undefined) {
        throw new Error('Expected the first order to be in progress')
    }
    expect(orders).toHaveLength(1)
    expect(first.waiting).toBeUndefined()
    expect(archive.view(other, 1).orders[0]?.waiting).toEqual({
        reason: 'queued',
    })

    nestor.locationId = 'map-2-1'
    economy.update(first.readyAt)
    expect(archive.view(other, first.readyAt).orders[0]?.waiting).toEqual({
        reason: 'artisan_unavailable',
    })
    nestor.locationId = CENTER_LOCATION_ID
    const resumesAt = first.readyAt + 1
    economy.update(resumesAt)
    const resumed = archive.view(other, resumesAt).orders[0]
    expect(resumed?.waiting).toBeUndefined()
    expect(resumed?.readyAt).toBe(resumesAt + 3900)
    expect(otherWallet.gold).toBe(96)
})

function surveyedDungeon() {
    const floor = world.dungeons[0]
    if (floor === undefined) {
        throw new Error('Missing dungeon fixture')
    }
    const room = world
        .cartographyRooms(floor.id)
        .find(({ secretId }) => secretId === undefined)
    if (room === undefined) {
        throw new Error('Missing dungeon room fixture')
    }
    return {
        ...emptyCartographyMap(
            world.epoch,
            floor.dungeonId,
            'dungeon',
            floor.name,
            'Путник'
        ),
        floors: [
            {
                id: floor.id,
                floor: floor.floor,
                width: 20,
                height: 20,
                roomCount: 1,
                rooms: [{ id: room.id, bounds: room.bounds }],
                corridors: [],
            },
        ],
        coverage: 1,
        revision: 1,
    }
}

it('lets a later order use the warehouse when the earlier order cannot start', () => {
    const { archive, economy, nestor, other, player, wallet } = fixture()
    replaceWarehouseSupplies(
        economy,
        createItemInstance('map_paper', 2),
        { ...createItemInstance('quill'), durability: 1 },
        { ...createItemInstance('map_ink'), durability: 2 }
    )
    const otherWallet = { ...createAdventureState(), gold: 100 }
    const document = surveyedDungeon()
    const map = createCartographyItem(document)
    other.inventory.push(map)
    expect(archive.quote(other, map.instanceId).accepted).toBe(true)
    const quote = archive.view(other, 0).quote
    expect(
        archive.sell(
            other,
            otherWallet,
            map.instanceId,
            quote?.revision ?? '',
            1
        ).accepted
    ).toBe(true)

    expect(
        archive.place(player, nestor, wallet, 'surface', 8, 0).accepted
    ).toBe(true)
    expect(
        archive.place(other, nestor, otherWallet, document.key, 6, 1).accepted
    ).toBe(true)
    expect(archive.view(player, 1).orders[0]?.readyAt).toBeUndefined()
    expect(archive.view(other, 1).orders[0]?.readyAt).toBe(3301)
})

it('keeps a separate archive for each dungeon and rejects maps from another world', () => {
    const { archive, player, wallet } = fixture()
    const document = surveyedDungeon()
    const stale = createCartographyItem({ ...document, epoch: 'other-world' })
    player.inventory.push(stale)
    expect(archive.quote(player, stale.instanceId).accepted).toBe(false)
    const map = createCartographyItem(document)
    player.inventory.push(map)
    expect(archive.quote(player, map.instanceId).accepted).toBe(true)
    const quote = archive.view(player, 0).quote
    expect(quote).toMatchObject({ newCount: 1, total: 1 })
    expect(
        archive.sell(player, wallet, map.instanceId, quote?.revision ?? '', 1)
            .accepted
    ).toBe(true)
    expect(wallet.gold).toBe(101)
    expect(archive.view(player, 0).offerMaps).toContainEqual({
        key: document.key,
        name: document.name,
        coverage: 1,
        price: 6,
    })
})
