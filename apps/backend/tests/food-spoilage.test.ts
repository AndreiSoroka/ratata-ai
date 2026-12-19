import {
    COOKING_DRY_STORE_MULTIPLIER,
    isEdibleItem,
    ITEM_DEFINITIONS,
    type ItemId,
    itemIds,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { npcAiDecisionError } from '../src/ai/actions'
import { GameCharacter } from '../src/game/character'
import {
    effectiveMaxEnergy,
    effectiveMaxMana,
} from '../src/game/effectiveResources'
import { spoilExpiredItem, spoilExpiredItems } from '../src/game/foodSpoilage'
import {
    addInventoryItem,
    addInventoryItems,
    consumeInventoryPortion,
    createItemInstance,
    snapshotItem,
    transferInventoryQuantity,
} from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { npcLootIntention } from '../src/game/npcLootPolicy'
import { GameRoom } from '../src/game/room'
import { type WorldChest } from '../src/game/worldChest'
import { WorldInventory } from '../src/game/worldInventory'
import { generateChestContents } from '../src/game/worldInventoryHelpers'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const locationId = 'test'
const stand = { x: 80, y: 80 }
const navigation = new NavigationService({
    id: locationId,
    solidLayerNames: [],
    width: 20,
    height: 20,
    tileWidth: 16,
    tileHeight: 16,
    solid: Array<boolean>(400).fill(false),
})

function character(archetype: 'human' | 'skeleton' = 'human'): GameCharacter {
    const actor = new GameCharacter({
        id: archetype,
        nickname: archetype,
        archetype,
        controllerKind: 'network_player',
        spawnPosition: stand,
    })
    actor.locationId = locationId
    return actor
}

function baked(itemId: ItemId, expiresAt = 100) {
    return { ...createItemInstance(itemId), expiresAt }
}

describe('apple stack freshness', () => {
    it('keeps the earlier deadline when a second batch refills the first batch’s remainder', () => {
        const partial = { ...baked('food', 90), quantity: 4 }
        const batch = { ...baked('food', 100), quantity: 3 }
        const bag = [partial]
        expect(addInventoryItems(bag, [batch, baked('food', 50)])).toBe(true)
        expect(bag).toEqual([
            { ...partial, quantity: 5 },
            { ...batch, expiresAt: 50 },
        ])
    })

    it('fills the closest expiry first and sends the remainder to the next closest slot', () => {
        const oldest = { ...baked('food', 10), quantity: 2 }
        const closest = { ...baked('food', 55), quantity: 4 }
        const next = { ...baked('food', 40), quantity: 3 }
        const bag = [oldest, closest, next]
        expect(
            addInventoryItem(bag, { ...baked('food', 50), quantity: 2 })
        ).toBe(true)
        expect(bag).toEqual([
            oldest,
            { ...closest, quantity: 5, expiresAt: 50 },
            { ...next, quantity: 4 },
        ])
    })

    it.each([
        [51, 49],
        [49, 51],
        [50, 50],
    ] as const)(
        'breaks equal expiry differences by slot order (%s, %s)',
        (a, b) => {
            const first = baked('food', a)
            const second = baked('food', b)
            const bag = [first, second]
            expect(addInventoryItem(bag, baked('food', 50))).toBe(true)
            expect(bag).toEqual([
                { ...first, quantity: 2, expiresAt: Math.min(a, 50) },
                second,
            ])
        }
    )

    it('keeps the earliest deadline through a partial transfer, a meal and spoilage', () => {
        const older = createItemInstance('food', 4, 1000)
        const newer = createItemInstance('food', 2, 2000)
        const source = [older]
        const bag = [newer]
        expect(
            transferInventoryQuantity(source, bag, older.instanceId, 3)
        ).toBeDefined()
        expect(source).toEqual([
            {
                instanceId: older.instanceId,
                itemId: 'food',
                expiresAt: older.expiresAt,
            },
        ])
        expect(bag).toEqual([
            { ...newer, quantity: 5, expiresAt: older.expiresAt },
        ])
        expect(consumeInventoryPortion(bag, newer.instanceId)).toBe(true)
        const deadline = 1000 + 2 * 60 * 60_000
        expect(spoilExpiredItems(bag, deadline - 1)).toBe(bag)
        const spoiled = spoilExpiredItems(bag, deadline)
        expect(spoiled).toEqual([
            {
                instanceId: newer.instanceId,
                itemId: 'spoiled_food',
                quantity: 4,
            },
        ])
        expect(addInventoryItem(spoiled, createItemInstance('wood'))).toBe(true)
    })

    it('leaves full apple stacks and their expiry untouched when adding older fruit', () => {
        const full = createItemInstance('food', 5, 2000)
        const older = createItemInstance('food', 1, 1000)
        const bag = [full]
        expect(addInventoryItem(bag, older)).toBe(true)
        expect(bag).toEqual([full, older])
    })
})

describe('food shelf life', () => {
    it('sets shelf life on every edible item at creation and extends only baked goods', () => {
        const now = 42_000
        for (const id of itemIds.filter(isEdibleItem)) {
            const life = ITEM_DEFINITIONS[id].shelfLifeMs
            expect(life).toBeGreaterThan(0)
            expect(createItemInstance(id, 1, now).expiresAt).toBe(
                now + (life ?? 0)
            )
        }
        const apple = createItemInstance(
            'food',
            1,
            now,
            COOKING_DRY_STORE_MULTIPLIER
        )
        const bread = createItemInstance(
            'bread',
            1,
            now,
            COOKING_DRY_STORE_MULTIPLIER
        )
        expect(apple.expiresAt).toBe(now + 2 * 60 * 60_000)
        expect(apple).not.toHaveProperty('shelfLifeMs')
        expect(bread.expiresAt).toBe(now + 60 * 60_000)
        expect(bread.shelfLifeMs).toBe(60 * 60_000)
        expect(
            generateChestContents(true, undefined, false, now)[0]?.expiresAt
        ).toBe(apple.expiresAt)
    })

    it('starts a legacy apple at full freshness once and later spoils the same instance', () => {
        const old = { instanceId: 'legacy-apple', itemId: 'food' } as const
        const now = 42_000
        const expiresAt = now + 2 * 60 * 60_000
        const stamped = spoilExpiredItem(old, now)
        expect(stamped).toEqual({ ...old, expiresAt })
        expect(spoilExpiredItem(stamped, expiresAt - 1)).toBe(stamped)
        expect(spoilExpiredItem(stamped, expiresAt)).toEqual({
            instanceId: old.instanceId,
            itemId: 'spoiled_food',
        })
    })
})

describe('freshness on the real server clock', () => {
    it('converts only the expired item and retains its identity', () => {
        const apple = createItemInstance('food')
        const bread = baked('bread')
        const items = [apple, bread]
        expect(spoilExpiredItems(items, 99)).toBe(items)
        expect(snapshotItem(bread)).toMatchObject({ expiresAt: 100 })
        expect(spoilExpiredItems(items, 100)).toEqual([
            apple,
            { instanceId: bread.instanceId, itemId: 'spoiled_food' },
        ])
        expect(items[1]).toBe(bread)
    })

    it('spoilage covers chest, corpse, cart and loose loot at the same deadline', () => {
        const make = (kind: 'chest' | 'corpse' | 'cart'): WorldChest => {
            const container = {
                id: kind,
                position: stand,
                opened: false,
                contents: [baked('bread')],
            }
            return kind === 'cart'
                ? {
                      ...container,
                      kind,
                      facing: 'down',
                      locationId,
                      carrierId: undefined,
                      attachmentRevision: 0,
                  }
                : { ...container, kind }
        }
        const containers = [make('chest'), make('corpse'), make('cart')]
        const world = new WorldInventory(
            navigation,
            locationId,
            undefined,
            undefined,
            false,
            new Map(containers.map((container) => [container.id, container])),
            () => 99
        )
        world.dropItemNear(baked('apple_pie'), stand)
        world.spoilFood(99)
        expect(world.snapshotItems()[0]).toMatchObject({
            itemId: 'apple_pie',
            expiresAt: 100,
        })
        expect(containers.map(({ contents }) => contents[0]?.itemId)).toEqual([
            'bread',
            'bread',
            'bread',
        ])
        world.spoilFood(100)
        expect(world.snapshotItems()[0]).toMatchObject({
            itemId: 'spoiled_food',
        })
        expect(world.snapshotItems()[0]).not.toHaveProperty('expiresAt')
        for (const { contents } of containers) {
            expect(contents[0]).toMatchObject({ itemId: 'spoiled_food' })
            expect(contents[0]).not.toHaveProperty('expiresAt')
        }
    })

    it('spoils bag contents before the first joined snapshot after a pause', () => {
        vi.stubGlobal('Bun', { env: {} })
        let wall = 1_000
        const room = new GameRoom(undefined, {
            emptyWorldMode: 'paused_when_empty',
            worldClock: () => wall,
        })
        try {
            const first = joinScenarioRoom(room, 'Before Bread Expires')
            const bread = baked('bread', 2_000)
            first.actor.inventory.push(bread)
            room.handleClose(first.socket)
            wall = 2_000
            const resumed = joinScenarioRoom(room, first.actor.nickname)
            expect(resumed.actor).toBe(first.actor)
            const init = resumed.sent.find(
                (message) => message.type === 'world_init'
            )
            expect(init?.snapshot).toMatchObject({
                serverTime: 1_000,
                realTime: 2_000,
            })
            expect(
                init?.snapshot.characters.find(
                    ({ id }) => id === first.actor.id
                )?.inventory
            ).toContainEqual({
                instanceId: bread.instanceId,
                itemId: 'spoiled_food',
            })
        } finally {
            room.stop()
            vi.unstubAllGlobals()
        }
    })
})

describe('recovery from meals', () => {
    const world = new WorldInventory(
        navigation,
        locationId,
        undefined,
        undefined,
        false,
        undefined,
        () => 100
    )

    it('allows mana-only and energy-only recovery with full HP, capped at effective maxima', () => {
        const eater = character()
        eater.mana = effectiveMaxMana(eater) - 5
        eater.energy = effectiveMaxEnergy(eater) - 80
        const apple = createItemInstance('food')
        const bun = baked('charm_bun', 101)
        const flatbread = baked('road_flatbread', 101)
        eater.inventory.push(apple, bun, flatbread)
        expect(npcLootIntention(eater)).toMatchObject({
            action: 'eat',
            itemInstanceId: bun.instanceId,
        })
        expect(
            world.applyInventoryAction(eater, 'eat', apple.instanceId, 20)
        ).toEqual([])
        expect(
            world.applyInventoryAction(eater, 'eat', bun.instanceId, 20)[0]
        ).toMatchObject({ kind: 'item_eat', itemId: 'charm_bun' })
        expect(eater.mana).toBe(effectiveMaxMana(eater))
        expect(
            world.applyInventoryAction(
                eater,
                'eat',
                flatbread.instanceId,
                20
            )[0]
        ).toMatchObject({ kind: 'item_eat', itemId: 'road_flatbread' })
        expect(eater.energy).toBe(effectiveMaxEnergy(eater) - 40)
        expect(eater.hp).toBe(eater.maxHp)
        expect(eater.inventory).toEqual([apple])
    })

    it('rejects expired food immediately, and rejects all food for the undead', () => {
        const human = character()
        human.hp = 1
        const bread = baked('bread', 100)
        human.inventory.push(bread)
        expect(
            world.applyInventoryAction(human, 'eat', bread.instanceId, 20)
        ).toEqual([])
        expect(human.hp).toBe(1)
        expect(human.inventory).toEqual([
            { instanceId: bread.instanceId, itemId: 'spoiled_food' },
        ])

        const undead = character('skeleton')
        undead.hp = 1
        undead.mana = 0
        undead.energy = 0
        const food = baked('road_flatbread', 101)
        undead.inventory.push(food)
        expect(
            world.applyInventoryAction(undead, 'eat', food.instanceId, 20)
        ).toEqual([])
        expect(undead.inventory).toEqual([food])
    })

    it('discards spoiled food without leaving loot and rejects discarding a fresh item', () => {
        const actor = character()
        const fresh = createItemInstance('food', 1, 100)
        const expired = { ...createItemInstance('food', 1, 0), expiresAt: 100 }
        actor.inventory.push(fresh, expired)
        const discard = (itemInstanceId: string) => {
            const command = {
                type: 'inventory_action',
                action: 'discard',
                itemInstanceId,
            } as const
            expect(
                npcAiDecisionError(actor, 'companion', command)
            ).toBeUndefined()
            return world.handleInventoryAction(actor, command, 20)
        }
        expect(discard(fresh.instanceId).accepted).toBe(false)
        expect(discard(expired.instanceId)).toMatchObject({
            accepted: true,
            events: [{ kind: 'item_discard', itemId: 'spoiled_food' }],
        })
        expect(discard(expired.instanceId).accepted).toBe(false)
        expect(actor.inventory).toEqual([fresh])
        expect(world.snapshotItems()).toEqual([])
    })
})
