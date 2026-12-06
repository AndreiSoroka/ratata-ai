import type { ItemId } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import {
    effectiveMaxEnergy,
    effectiveMaxMana,
} from '../src/game/effectiveResources'
import { spoilExpiredItems } from '../src/game/foodSpoilage'
import { createItemInstance, snapshotItem } from '../src/game/inventory'
import { NavigationService } from '../src/game/navigation'
import { npcLootIntention } from '../src/game/npcLootPolicy'
import { GameRoom } from '../src/game/room'
import { type WorldChest } from '../src/game/worldChest'
import { WorldInventory } from '../src/game/worldInventory'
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
            new Map(containers.map((container) => [container.id, container]))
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
})
