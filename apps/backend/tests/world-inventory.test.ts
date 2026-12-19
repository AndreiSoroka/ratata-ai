import {
    CHEST_CAPACITY,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { satietyPoints } from '../src/game/characterHunger'
import { createCharacterSnapshot } from '../src/game/characterSnapshot'
import { advanceEquipmentChange } from '../src/game/equipmentChange'
import { createItemInstance } from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { RewardReservations } from '../src/game/rewardReservations'
import { WorldInventory } from '../src/game/worldInventory'

const chestPosition = { x: 104, y: 72 }

afterEach(() => {
    vi.restoreAllMocks()
})

it('eats food for satiety alone and honors reserved portions', () => {
    const world = new WorldInventory(fakeNavigation)
    const player = createPlayerAt(chestPosition)
    const apples = createItemInstance('food', 2)
    const bread = createItemInstance('bread')
    player.inventory.push(apples, bread)
    player.satietyReserveMs = SATIETY_DURATION_MS / 2
    const reservation = new RewardReservations()
    expect(
        reservation.reserve(
            'promised-apple',
            { inventory: player.inventory, wallet: { gold: 0 } },
            0,
            [{ instanceId: apples.instanceId, quantity: 1 }]
        )
    ).toBe(true)
    expect(
        world.applyInventoryAction(player, 'eat', apples.instanceId, 1000)
    ).toMatchObject([{ kind: 'item_eat', itemId: 'food', amount: 0 }])
    expect(satietyPoints(player)).toBe(65)
    expect(
        world.applyInventoryAction(player, 'eat', apples.instanceId, 1000)
    ).toEqual([])
    expect(
        world.applyInventoryAction(player, 'eat', bread.instanceId, 1000)
    ).toMatchObject([{ kind: 'item_eat', itemId: 'bread', amount: 0 }])
    expect(satietyPoints(player)).toBe(MAX_SATIETY)
    expect(player.inventory).toEqual([apples])
})

it('restores up to 25 HP from one food item with the Life ration star', () => {
    const world = new WorldInventory(fakeNavigation)
    const player = createPlayerAt(chestPosition)
    player.progression.constellations.opened.add('life.ration')
    player.hp = 1
    const first = createItemInstance('food')
    const second = createItemInstance('food')
    const third = createItemInstance('food')
    player.inventory.push(first, second, third)

    expect(
        world.applyInventoryAction(player, 'eat', first.instanceId, 1000)
    ).toEqual([
        { kind: 'item_eat', actorId: player.id, itemId: 'food', amount: 25 },
    ])
    expect(player.hp).toBe(26)
    expect(
        world.applyInventoryAction(player, 'eat', first.instanceId, 1001)
    ).toEqual([])
    expect(
        world.applyInventoryAction(player, 'eat', second.instanceId, 1002)[0]
    ).toMatchObject({
        kind: 'item_eat',
        amount: player.maxHp - 26,
    })
    expect(player.hp).toBe(player.maxHp)
    expect(
        world.applyInventoryAction(player, 'eat', third.instanceId, 1003)
    ).toEqual([])
    expect(player.inventory).toEqual([third])
})

describe('world inventory chests', () => {
    it('keeps unopened empty chests closed until they are hit', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.99)
        const world = new WorldInventory(fakeNavigation)
        const player = createPlayerAt(chestPosition)

        expect(world.snapshotChests()).toEqual([
            expect.objectContaining({
                itemCount: 0,
                state: 'closed',
            }),
        ])

        player.attackZones = [attackZoneAround(chestPosition, player.id)]

        expect(world.openChestsHitBy(player)).toEqual([
            {
                actorId: player.id,
                chestId: 'chest_forest_1',
                kind: 'chest_open',
            },
        ])
        expect(world.snapshotChests()).toEqual([
            expect.objectContaining({
                itemCount: 0,
                state: 'open',
            }),
        ])
        expect(world.snapshotItems()).toEqual([])
    })

    it('drops generated chest contents once and equips picked up weapons', () => {
        vi.spyOn(Math, 'random')
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0)
        const world = new WorldInventory(fakeNavigation)
        const player = createPlayerAt(chestPosition)
        player.attackZones = [attackZoneAround(chestPosition, player.id)]

        expect(world.openChestsHitBy(player)).toEqual([
            {
                actorId: player.id,
                chestId: 'chest_forest_1',
                kind: 'chest_open',
            },
        ])
        expect(world.snapshotChests()).toEqual([
            expect.objectContaining({
                itemCount: 0,
                state: 'open',
            }),
        ])
        expect(world.snapshotItems().map((item) => item.itemId)).toEqual([
            'simple_sword',
            'food',
            'boots',
        ])
        expect(world.openChestsHitBy(player)).toEqual([])

        for (const item of world.snapshotItems()) {
            player.position = item.position
            expect(world.pickupNearestItem(player)).toEqual([
                expect.objectContaining({
                    itemId: item.itemId,
                    kind: 'item_pickup',
                }),
            ])
        }

        const sword = player.inventory.find(
            (item) => item.itemId === 'simple_sword'
        )

        if (sword === undefined) {
            throw new Error('simple sword was not picked up')
        }

        expect(world.snapshotItems()).toEqual([])
        expect(
            world.applyInventoryAction(player, 'equip', sword.instanceId, 1000)
        ).toMatchObject([{ kind: 'equipment_change', phase: 'started' }])
        expect(advanceEquipmentChange(player, 2000)).toEqual([
            expect.objectContaining({
                actorId: player.id,
                itemId: 'simple_sword',
                kind: 'item_equip',
            }),
        ])
        expect(player.equipment.weapon?.itemId).toBe('simple_sword')
        expect(createCharacterSnapshot(player, 2000).stats).toMatchObject({
            maxDamage: 12,
            minDamage: 8,
        })
    })
})

describe('world inventory stashing', () => {
    it('uses the same slot limit when quickly stashing into a nearby closed chest', () => {
        const world = new WorldInventory(
            fakeNavigation,
            fakeNavigation.grid.id,
            undefined,
            () => 0.99
        )
        const player = createPlayerAt(chestPosition)
        const items = Array.from({ length: CHEST_CAPACITY }, () =>
            createItemInstance('food', 5)
        )
        const overflow = createItemInstance('wood')
        player.inventory = [...items, overflow]
        for (const item of items) {
            expect(
                world.applyInventoryAction(player, 'stash', item.instanceId)[0]
                    ?.kind
            ).toBe('item_stash')
        }
        expect(
            world.applyInventoryAction(player, 'stash', overflow.instanceId)[0]
        ).toMatchObject({
            kind: 'notice',
            text: 'В сундуке нет места.',
            audienceIds: [player.id],
        })
        expect(player.inventory).toEqual([overflow])
        expect(world.snapshotChests()[0]).toMatchObject({
            itemCount: CHEST_CAPACITY,
            state: 'closed',
        })
        expect(world.snapshotItems()).toEqual([])
    })

    it('stores a real item in a closed chest until the chest is hit', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.99)
        const world = new WorldInventory(fakeNavigation)
        const player = createPlayerAt(chestPosition)
        const food = createItemInstance('food')
        player.inventory.push(food)

        expect(
            world.applyInventoryAction(player, 'stash', food.instanceId)
        ).toEqual([
            {
                actorId: player.id,
                chestId: 'chest_forest_1',
                itemId: 'food',
                kind: 'item_stash',
                audienceIds: [player.id],
            },
        ])
        expect(world.snapshotChests()).toEqual([
            expect.objectContaining({
                itemCount: 1,
                state: 'closed',
            }),
        ])

        player.attackZones = [attackZoneAround(chestPosition, player.id)]
        world.openChestsHitBy(player)

        expect(world.snapshotChests()).toEqual([
            expect.objectContaining({
                itemCount: 0,
                state: 'open',
            }),
        ])
        expect(world.snapshotItems()).toEqual([
            expect.objectContaining({
                itemId: 'food',
            }),
        ])
    })
})

function createPlayerAt(position: { x: number; y: number }): GameCharacter {
    return new GameCharacter({
        archetype: 'human',
        controllerKind: 'network_player',
        id: 'player',
        nickname: 'Player',
        spawnPosition: position,
    })
}

function attackZoneAround(position: { x: number; y: number }, ownerId: string) {
    return {
        maxX: position.x + 8,
        maxY: position.y + 8,
        minX: position.x - 8,
        minY: position.y - 8,
        ownerId,
    }
}

const fakeNavigation = new NavigationService({
    width: 15,
    height: 10,
    id: 'map-2-2',
    solid: Array<boolean>(150).fill(false),
    solidLayerNames: [],
    tileWidth: 16,
    tileHeight: 16,
})
