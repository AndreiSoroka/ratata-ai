import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    type ClientMessage,
    type ItemId,
    type Vector2,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { createItemInstance } from '../src/game/inventory'
import { type MapGrid, NavigationService } from '../src/game/navigation'
import { GameRoom, type GameRoomOptions } from '../src/game/room'
import { roomTickMs } from '../src/game/roomLoop'
import { dropPosition } from '../src/game/worldInventoryHelpers'
import { WorldMaps } from '../src/game/worldMaps'
import { joinChestRoom } from './chestTestHelpers'

const origin = { x: 216, y: 216 }
const startTime = 10_000
const rooms: GameRoom[] = []

afterEach(() => {
    for (const room of rooms.splice(0)) {
        room.stop()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it.each(
    [
        [] as const,
        ['old_sword'] as const,
        ['old_sword', 'simple_sword'] as const,
    ].map((swords) => ({ swords, count: swords.length }))
)(
    'raises two hostile skeletons together in Novogorod with $count dropped swords',
    ({ swords, count }) => {
        const f = fixture()
        const weapons = swords.map((itemId, index) =>
            f.drop(itemId, 33 - index)
        )
        const unrelated = f.drop('axe')
        f.dropBones(9)
        const before = f.snapshot()
        expect(before.characters.filter(isSkeleton)).toEqual([])
        expect(before.items.filter(isBone)).toHaveLength(9)

        f.drop('bone')
        const after = f.snapshot()
        expect(after.tick).toBe(before.tick)
        const spawned = after.characters.filter(isSkeleton)
        expect(spawned).toHaveLength(2)
        expect(spawned[0]?.position).not.toEqual(spawned[1]?.position)
        expect(spawned.map(({ relationship }) => relationship)).toEqual([
            'hostile',
            'hostile',
        ])
        expect(
            spawned.filter(({ visualId }) => visualId === 'skeleton')
        ).toHaveLength(count)
        expect(
            spawned.filter(({ visualId }) => visualId === 'skeleton_swordless')
        ).toHaveLength(2 - count)
        expect(after.items.map(({ itemId }) => itemId)).toEqual([
            unrelated.itemId,
        ])
        const equipped = spawned.flatMap(({ id }) => {
            const weapon = f.room.getCharacter(id)?.equipment.weapon
            return weapon === undefined ? [] : [weapon]
        })
        expect(equipped).toHaveLength(count)
        for (const weapon of weapons) {
            expect(equipped.some((item) => item === weapon)).toBe(true)
        }
    }
)

it('keeps the farther sword and an extra bone when two drops arrive on the same tick', () => {
    const f = fixture()
    const near = f.dropAt('old_sword', origin)
    const next = f.dropAt('simple_sword', { x: origin.x + 12, y: origin.y })
    f.dropAt('old_sword', { x: origin.x + 30, y: origin.y })
    const fartherSword = f.snapshot().items.at(-1)
    assert(fartherSword !== undefined)
    for (let count = 0; count < 9; count++) {
        f.dropAt('bone', origin)
    }

    const tenth = f.dropAt('bone', origin)
    f.dropAt('bone', origin)
    f.send({
        type: 'inventory_action',
        action: 'drop',
        itemInstanceId: tenth.instanceId,
    })

    const snapshot = f.snapshot()
    const spawned = snapshot.characters.filter(isSkeleton)
    expect(spawned).toHaveLength(2)
    expect(
        spawned.map(({ id }) => f.room.getCharacter(id)?.equipment.weapon)
    ).toEqual(expect.arrayContaining([near, next]))
    expect(snapshot.items).toContainEqual(fartherSword)
    expect(snapshot.items.filter(isBone)).toHaveLength(1)
    expect(snapshot.items).toHaveLength(2)
})

it.each([
    { distance: 48, expected: 2 },
    { distance: 49, expected: 0 },
])(
    'uses the landed bone as the center of the 48-pixel radius ($distance)',
    ({ distance, expected }) => {
        const f = fixture()
        for (let count = 0; count < 9; count++) {
            f.dropAt('bone', origin)
        }
        f.dropAt('bone', { x: origin.x + distance, y: origin.y })

        const snapshot = f.snapshot(undefined, false)
        expect(snapshot.characters.filter(isSkeleton)).toHaveLength(expected)
        expect(snapshot.items.filter(isBone)).toHaveLength(
            expected === 2 ? 0 : 10
        )
    }
)

it.each(['wall', 'closed door'] as const)(
    'does not combine bones within 48 pixels across a %s',
    (barrier) => {
        const left = { x: 104, y: origin.y }
        const right = { x: 152, y: origin.y }
        const navigation = testNavigation({
            solid: Array.from(
                { length: 400 },
                (_, cell) =>
                    cell % 20 === 8 &&
                    (barrier === 'wall' || Math.floor(cell / 20) !== 13)
            ),
            ...(barrier === 'wall'
                ? {}
                : {
                      doors: [
                          {
                              id: 'bone-test-door',
                              initialState: 'open',
                              locationId: CENTER_LOCATION_ID,
                              bounds: { x: 128, y: 208, width: 16, height: 16 },
                          },
                      ],
                  }),
        })
        const f = fixture(navigation)
        if (barrier === 'closed door') {
            expect(navigation.setDoorState('bone-test-door', 'closed')).toBe(
                true
            )
        }
        expect(navigation.hasLineOfSight(left, right)).toBe(false)
        for (let count = 0; count < 9; count++) {
            f.dropAt('bone', left)
        }
        f.dropAt('bone', right)

        const snapshot = f.snapshot(undefined, false)
        expect(snapshot.characters.filter(isSkeleton)).toEqual([])
        expect(
            snapshot.items.filter(isBone).map(({ position }) => position)
        ).toEqual([...Array.from({ length: 9 }, () => left), right])
    }
)

it('does not combine piles at nearby coordinates on different dungeon floors', () => {
    const maps = new WorldMaps({ seed: 'dungeon-9' })
    const first = 'dungeon-small'
    const second = 'dungeon-small-floor-2'
    const f = fixture(maps.navigation(CENTER_LOCATION_ID), { worldMaps: maps })
    const firstNavigation = maps.navigation(first)
    const secondNavigation = maps.navigation(second)
    const tile = firstNavigation.findWalkableTileNear(
        { x: 8, y: 8 },
        (candidate) => !secondNavigation.isSolidTile(candidate)
    )
    assert(tile !== undefined)
    const before = [first, second].map((id) =>
        f.snapshot(id, false).characters.filter(isSkeleton)
    )
    f.actor.position = firstNavigation.tileToWorld(tile)
    f.actor.locationId = first
    f.dropBones(9)
    f.actor.locationId = second
    f.drop('bone')

    const floors = [first, second].map((id) => f.snapshot(id, false))
    expect(floors.map(({ items }) => items.filter(isBone).length)).toEqual([
        9, 1,
    ])
    expect(
        floors.map(({ characters }) => characters.filter(isSkeleton))
    ).toEqual(before)
})

it('preserves the ingredients until a new bone falls after space for both skeletons opens', () => {
    const doorId = 'bone-corridor-door'
    const navigation = testNavigation({
        solid: Array.from({ length: 400 }, (_, cell) => {
            const x = cell % 20
            const y = Math.floor(cell / 20)
            const inside = x >= 9 && x <= 17 && y >= 9 && y <= 17
            const corridor = x === 13 && y >= 13 && y <= 15
            return inside && !corridor
        }),
        doors: [
            {
                id: doorId,
                locationId: CENTER_LOCATION_ID,
                initialState: 'open',
                bounds: { x: 208, y: 240, width: 16, height: 16 },
            },
        ],
    })
    const f = fixture(navigation)
    f.send({ type: 'world_interact', objectId: doorId, doorAction: 'close' })
    expect(navigation.door(doorId)?.state).toBe('closed')
    f.drop('old_sword')
    f.drop('simple_sword')
    f.dropBones(11)

    const blocked = f.snapshot(undefined, false)
    expect(blocked.characters.filter(isSkeleton)).toEqual([])
    expect(blocked.items.filter(isBone)).toHaveLength(11)
    expect(
        blocked.items.filter(({ itemId }) => itemId.endsWith('_sword'))
    ).toHaveLength(2)

    f.send({ type: 'world_interact', objectId: doorId, doorAction: 'open' })
    expect(navigation.door(doorId)?.state).toBe('open')
    expect(f.snapshot(undefined, false).characters.filter(isSkeleton)).toEqual(
        []
    )
    f.drop('bone')
    const opened = f.snapshot(undefined, false)
    expect(opened.characters.filter(isSkeleton)).toHaveLength(2)
    expect(opened.items.map(({ itemId }) => itemId)).toEqual(['bone', 'bone'])
})

it('returns one skeleton after a minute and permanently defeats the one whose bone is taken', () => {
    vi.useFakeTimers()
    const f = fixture()
    const sword = f.drop('old_sword', 31)
    f.dropBones(10)
    const spawned = f.snapshot().characters.filter(isSkeleton)
    const armed = spawned.find(({ visualId }) => visualId === 'skeleton')
    const unarmed = spawned.find(
        ({ visualId }) => visualId === 'skeleton_swordless'
    )
    assert(armed !== undefined && unarmed !== undefined)
    const returning = f.room.getCharacter(armed.id)
    const defeated = f.room.getCharacter(unarmed.id)
    assert(returning !== undefined && defeated !== undefined)
    for (const target of [returning, defeated]) {
        f.room.publishEvents(
            resolveCharacterDamage({
                actor: f.actor,
                target,
                amount: 1_000,
                damageKind: 'physical',
                respawnDelayMs: 15_000,
                now: startTime,
            }).events
        )
    }
    const bodies = f
        .snapshot()
        .chests.filter(
            ({ corpse }) =>
                corpse?.characterId === armed.id ||
                corpse?.characterId === unarmed.id
        )
    expect(bodies.map(({ corpse }) => corpse)).toEqual(
        expect.arrayContaining([
            expect.objectContaining({
                characterId: armed.id,
                visualId: 'skeleton',
            }),
            expect.objectContaining({
                characterId: unarmed.id,
                visualId: 'skeleton_swordless',
            }),
        ])
    )
    const corpse = bodies.find(
        ({ corpse }) => corpse?.characterId === unarmed.id
    )
    assert(corpse !== undefined)
    f.actor.position = { x: corpse.position.x - 16, y: corpse.position.y }
    f.send({ type: 'open_chest', chestId: corpse.id })
    const bone = f.snapshot().chest?.items.find(isBone)
    assert(bone !== undefined)
    f.send({
        type: 'take_chest_item',
        chestId: corpse.id,
        itemInstanceId: bone.instanceId,
    })
    expect(f.actor.inventory).toContainEqual(
        expect.objectContaining({ instanceId: bone.instanceId })
    )

    f.room.start()
    f.tickAt(startTime + 59_999)
    expect(returning.alive).toBe(false)
    expect(f.room.getCharacter(defeated.id)).toBeUndefined()
    f.tickAt(startTime + 60_000)
    expect(returning.alive).toBe(true)
    expect(returning.equipment.weapon).toBe(sword)
    expect(f.room.getCharacter(defeated.id)).toBeUndefined()
})

function testNavigation(overrides?: Partial<MapGrid>) {
    return new NavigationService({
        id: 'bone-spawn-test',
        width: 20,
        height: 20,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(400).fill(false),
        solidLayerNames: [],
        ...overrides,
    })
}

function fixture(navigation = testNavigation(), options?: GameRoomOptions) {
    vi.stubGlobal('Bun', { env: {} })
    let now = startTime
    const room = new GameRoom(navigation, { ...options, worldClock: () => now })
    rooms.push(room)
    const { actor, socket } = joinChestRoom(room, 'Bone tester')
    actor.position = { ...origin }
    const snapshot = (locationId = actor.locationId, observed = true) =>
        room.snapshot(now, locationId, observed ? actor.id : undefined)
    const send = (message: ClientMessage) =>
        room.handleMessage(socket, JSON.stringify(message))
    let drops = 0
    const drop = (itemId: ItemId, durability?: number) => {
        const item = createItemInstance(itemId)
        if (durability !== undefined) {
            item.durability = durability
        }
        actor.inventory.push(item)
        send({
            type: 'inventory_action',
            action: 'drop',
            itemInstanceId: item.instanceId,
        })
        expect(actor.inventory).not.toContain(item)
        drops++
        return item
    }
    return {
        actor,
        room,
        snapshot,
        send,
        drop,
        dropBones(count: number) {
            for (let bone = 0; bone < count; bone++) {
                drop('bone')
            }
        },
        dropAt(itemId: ItemId, position: Vector2) {
            const offset = dropPosition({ x: 0, y: 0 }, drops + 1)
            actor.position = {
                x: position.x - offset.x,
                y: position.y - offset.y,
            }
            return drop(itemId)
        },
        tickAt(time: number) {
            now = time
            vi.advanceTimersByTime(roomTickMs)
        },
    }
}

function isSkeleton(entry: { archetype: string }): boolean {
    return entry.archetype === 'skeleton'
}

function isBone(entry: { itemId: ItemId }): boolean {
    return entry.itemId === 'bone'
}
