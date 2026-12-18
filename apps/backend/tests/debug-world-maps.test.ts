import assert from 'node:assert/strict'

import {
    ASH_RITE_RULES,
    CENTER_LOCATION_ID,
    CHEST_CAPACITY,
    constellationIds,
    DEBUG_COMBAT_CAVE_ID,
    DEBUG_MERCHANT_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
    formatAuthoredText,
    HERB_KINDS,
    HERBALIST_MERCHANT_ID,
    storageCapacities,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { debugDungeonSpike } from '../../../scripts/generate-debug-dungeons.mjs'
import { createAdventureState } from '../src/game/adventureState'
import { ashBoundSkeletons } from '../src/game/ashSkeletonState'
import { GameCharacter } from '../src/game/character'
import { GameRoom } from '../src/game/room'
import { SAVVA_ID } from '../src/game/savvaTerritory'
import { playerSpawn } from '../src/game/spawns'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'
import { WorldObjects } from '../src/game/worldObjects'

afterEach(() => vi.unstubAllGlobals())

function fixture(seed = 'surface-setup') {
    const maps = new WorldMaps({ profile: 'debug', seed })
    const navigation = maps.navigation(CENTER_LOCATION_ID)
    return {
        maps,
        navigation,
        world: new WorldLocations(navigation, undefined, maps),
    }
}

it('serves a single 50 by 50 surface with five reachable cave entrances', () => {
    const { maps, navigation, world } = fixture()
    expect(world.locations.size).toBe(13)
    expect(world.get().description).toMatchObject({
        column: 0,
        row: 0,
        columns: 1,
        rows: 1,
        nameMessage: { key: 'authored.map.debugOrientation.name' },
        map: { width: 50, height: 50 },
    })
    const start = playerSpawn(navigation, 1)
    const entrances = navigation.grid.dungeonPassages ?? []
    expect(entrances).toHaveLength(5)
    expect(
        entrances.map(({ destinationLocationId }) => destinationLocationId)
    ).toContain(DEBUG_COMBAT_CAVE_ID)
    expect(entrances.at(-1)?.destinationLocationId).toBe(
        DEBUG_PROCEDURAL_CAVE_ID
    )
    for (const entrance of entrances) {
        expect(navigation.findPathWorld(start, entrance.position)).not.toEqual(
            []
        )
        expect(
            world.nextLocationToward(
                CENTER_LOCATION_ID,
                entrance.destinationLocationId
            )
        ).toBe(entrance.destinationLocationId)
    }
    expect(
        world.nextLocationToward(CENTER_LOCATION_ID, 'map-2-1')
    ).toBeUndefined()
    expect(maps.asset(maps.epoch, 'map-2-1')).toBeUndefined()
})

it('keeps the perimeter walkable and stops movement at the map bounds', () => {
    const { navigation } = fixture()
    const { width, height, solid } = navigation.grid
    for (const [index, blocked] of solid.entries()) {
        const x = index % width
        const y = Math.floor(index / width)
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
            expect(blocked).toBe(false)
        }
    }

    const start = playerSpawn(navigation, 1)
    for (const [tile, outward] of [
        [
            { x: 0, y: 25 },
            { x: -32, y: 0 },
        ],
        [
            { x: width - 1, y: 25 },
            { x: 32, y: 0 },
        ],
        [
            { x: 25, y: 0 },
            { x: 0, y: -32 },
        ],
        [
            { x: 25, y: height - 1 },
            { x: 0, y: 32 },
        ],
    ] as const) {
        const edge = navigation.tileToWorld(tile)
        expect(navigation.findPathWorld(start, edge).at(-1)).toEqual(edge)
        expect(navigation.moveWithCollision(edge, outward)).toEqual(edge)
    }
})

it('provides a reachable test grove with forest trees, apple trees and small pines', () => {
    const { maps, navigation } = fixture()
    const trees = (maps.adventureData().resourceNodes ?? []).filter(
        ({ source }) => source === 'tree'
    )
    expect(trees).toHaveLength(6)
    expect(trees.map(({ treeProfile }) => treeProfile)).toEqual([
        'forest',
        'forest',
        'apple',
        'apple',
        'pine',
        'pine',
    ])
    const start = playerSpawn(navigation, 1)
    for (const tree of trees) {
        const bounds = tree.collisionBounds
        assert(bounds !== undefined)
        expect(tree.remaining).toBe(tree.treeSize === 'small' ? 2 : 8)
        expect(
            navigation.isSolidTile(navigation.worldToTile(tree.position))
        ).toBe(true)
        expect(
            navigation.findPathWorld(start, {
                x: tree.position.x,
                y: bounds.y + bounds.height + 8,
            })
        ).not.toEqual([])
    }
})

it('names the debug hub when leaving a cave even though it shares the city identity', () => {
    const { maps, world } = fixture()
    const cave = maps.dungeons.find(({ floor }) => floor === 1)
    assert(cave !== undefined)
    const exit = world
        .get(cave.id)
        .navigation.grid.dungeonPassages?.find(
            ({ destinationLocationId }) =>
                destinationLocationId === CENTER_LOCATION_ID
        )
    assert(exit !== undefined)
    const player = new GameCharacter({
        id: 'tester',
        nickname: 'Tester',
        archetype: 'human',
        controllerKind: 'network_player',
        locationId: cave.id,
        spawnPosition: exit.position,
    })
    const notice = world.travel(player, { x: 0, y: -1 }, 10_000, exit.arrival)
    assert(notice !== undefined)
    expect(player.locationId).toBe(CENTER_LOCATION_ID)
    expect(notice.text).toBe('Локация: Полигон')
    expect(formatAuthoredText(notice.textMessage, 'en')).toBe(
        'Location: Proving Grounds'
    )
})

it('keeps the training dummy, herbs and services reachable', () => {
    const { maps, navigation } = fixture()
    const data = maps.adventureData()
    const start = playerSpawn(navigation, 1)
    const [dummy] = navigation.grid.training?.targets ?? []
    assert(dummy !== undefined)
    expect(dummy).toMatchObject({
        id: 'debug:training-dummy',
        visualId: 'training_dummy',
    })
    expect(navigation.door('debug:combat-gate')).toBeUndefined()
    expect(navigation.findPathWorld(start, dummy.position).at(-1)).toEqual(
        dummy.position
    )

    const herbs = (data.resourceNodes ?? []).filter(
        ({ kind }) => kind === 'herbs'
    )
    expect(herbs).toHaveLength(32)
    for (const kind of HERB_KINDS) {
        expect(herbs.filter(({ herbKind }) => herbKind === kind)).toHaveLength(
            8
        )
    }
    const bell = data.worldObjects?.find(({ kind }) => kind === 'bell')
    assert(bell !== undefined)
    const positions = [
        ...Object.values(navigation.grid.cityAnchors ?? {}),
        ...herbs.map(({ position }) => position),
        {
            x: bell.bounds.x + bell.bounds.width / 2,
            y: bell.bounds.y + bell.bounds.height / 2,
        },
    ]
    for (const position of positions) {
        expect(navigation.findPathWorld(start, position).at(-1)).toEqual(
            position
        )
    }
})

it('places one reachable experience stone for each constellation', () => {
    const { maps, navigation } = fixture()
    const objects = maps.adventureData().worldObjects ?? []
    const stones = objects.filter(({ kind }) => kind === 'mastery_stone')
    expect(stones.map((stone) => stone.masteryStone?.constellationId)).toEqual(
        constellationIds
    )
    const start = playerSpawn(navigation, 1)
    for (const stone of stones) {
        const { bounds, masteryStone } = stone
        assert(masteryStone !== undefined)
        const id = masteryStone.constellationId
        expect(stone).toMatchObject({
            id: `debug:mastery:${id}`,
            locationId: CENTER_LOCATION_ID,
            nameMessage: { key: `game.mastery.${id}` },
        })
        expect(masteryStone.color).toMatch(/^#[a-f0-9]{6}$/u)
        const position = {
            x: bounds.x + bounds.width / 2,
            y: bounds.y + bounds.height / 2,
        }
        expect(navigation.findPathWorld(start, position).at(-1)).toEqual(
            position
        )
    }
})

it('uses experience stones only in the debug profile and within reach', () => {
    const { maps, navigation } = fixture()
    const definitions = maps.adventureData().worldObjects ?? []
    const normal = new WorldObjects(definitions)
    const debug = new WorldObjects(
        definitions,
        undefined,
        undefined,
        undefined,
        undefined,
        true
    )
    const id = 'debug:mastery:blade'
    const stone = debug
        .snapshot(CENTER_LOCATION_ID)
        .find((object) => object.id === id)
    assert(stone !== undefined)
    expect(
        normal.snapshot(CENTER_LOCATION_ID).some((object) => object.id === id)
    ).toBe(false)
    const actor = new GameCharacter({
        id: 'tester',
        nickname: 'Tester',
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: playerSpawn(navigation, 1),
    })
    const state = createAdventureState()
    const now = 10_000
    expect(debug.interact(actor, state, id, navigation, now)).toEqual([])
    actor.position = { ...stone.position }
    expect(normal.interact(actor, state, id, navigation, now)).toEqual([])
    expect(actor.progression.masteries.blade.level).toBe(0)
    expect(debug.interact(actor, state, id, navigation, now)).toMatchObject([
        { actorId: actor.id, kind: 'skill_up', amount: 1 },
    ])
})

it('spawns the training dummy and test NPCs without free-roaming hostiles', () => {
    vi.stubGlobal('Bun', { env: {} })
    const now = 10_000
    const maps = new WorldMaps({ profile: 'debug', seed: 'surface-setup' })
    const navigation = maps.navigation(CENTER_LOCATION_ID)
    const room = new GameRoom(navigation, {
        worldMaps: maps,
        worldClock: () => now,
    })
    try {
        for (const id of [
            DEBUG_MERCHANT_ID,
            HERBALIST_MERCHANT_ID,
            SAVVA_ID,
            'npc_merchant_1',
        ]) {
            expect(room.getCharacter(id)).toMatchObject({
                locationId: CENTER_LOCATION_ID,
                controllerKind: 'scripted',
            })
        }
        const { characters } = room.snapshot(now)
        expect(
            characters.find(({ id }) => id === 'npc_friendly_girl_1')
        ).toMatchObject({
            interactions: { aiDialogue: false, whisper: false },
        })
        const savva = room.getCharacter(SAVVA_ID)
        assert(savva !== undefined)
        const skeletons = characters
            .filter(({ archetype }) => archetype === 'skeleton')
            .map(({ id }) => id)
            .sort()
        const guards = ashBoundSkeletons(savva)
        expect(guards).toHaveLength(ASH_RITE_RULES.orderSlots)
        expect(skeletons).toEqual(guards.map(({ id }) => id).sort())
        expect(
            room.getCharacter('debug:training-dummy')?.trainingTarget
        ).toBeDefined()
    } finally {
        room.stop()
    }
})

it('keeps authored placements fixed while the seed changes their loot and the generated cave', () => {
    const first = fixture()
    const replay = fixture()
    const different = fixture('second')
    const generatedFloors = new Set(
        first.maps.dungeons
            .filter(({ dungeonId }) => dungeonId === DEBUG_PROCEDURAL_CAVE_ID)
            .map(({ id }) => id)
    )
    const fixedAdventure = (maps: WorldMaps) => {
        const { resourceNodes, worldObjects } = maps.adventureData()
        return {
            resourceNodes: resourceNodes?.filter(
                ({ locationId }) => !generatedFloors.has(locationId)
            ),
            worldObjects: worldObjects?.filter(
                ({ locationId }) => !generatedFloors.has(locationId)
            ),
        }
    }
    expect(fixedAdventure(different.maps)).toEqual(fixedAdventure(first.maps))
    for (const id of first.world.locations.keys()) {
        const original = first.maps.asset(first.maps.epoch, id)
        const changedSeed = different.maps.asset(different.maps.epoch, id)
        expect(original).toEqual(replay.maps.asset(replay.maps.epoch, id))
        if (generatedFloors.has(id)) {
            expect(original).not.toEqual(changedSeed)
        } else {
            expect(original).toEqual(changedSeed)
        }
    }
    const chest = (world: WorldLocations) =>
        world.get().inventory.containers.ritualChest('debug:ash-chest')
    const contents = (world: WorldLocations) =>
        chest(world)?.contents.map(({ itemId }) => itemId)
    expect(chest(first.world)?.position).toEqual(
        chest(different.world)?.position
    )
    expect(contents(first.world)).toEqual(contents(replay.world))
    expect(contents(first.world)).toEqual(contents(different.world))
    const caveLoot = (maps: WorldMaps) =>
        maps.dungeons
            .filter(({ id }) => !generatedFloors.has(id))
            .flatMap(({ id }) =>
                (maps.secretDefinitions(id) ?? []).map(
                    ({ reward }) => reward?.chest.items
                )
            )
    expect(caveLoot(first.maps)).toEqual(caveLoot(replay.maps))
    expect(caveLoot(first.maps)).not.toEqual(caveLoot(different.maps))
    expect(first.world.get().inventory.snapshotChests()).toEqual(
        different.world.get().inventory.snapshotChests()
    )
    for (const { id } of first.maps.dungeons.filter(
        ({ id }) => !generatedFloors.has(id)
    )) {
        expect(first.world.get(id).inventory.snapshotChests()).toEqual([])
    }
})

it('provides reachable shared storage with finite general and cooking supplies', () => {
    const { maps, navigation, world } = fixture()
    const { inventory } = world.get()
    const chests = inventory.snapshotChests()
    expect(chests).toHaveLength(8)
    expect(chests.some(({ id }) => id === 'debug:ash-chest')).toBe(true)
    expect(maps.adventureData().worldObjects).toEqual(
        expect.arrayContaining([
            expect.objectContaining({ id: 'debug:sign:storage', kind: 'sign' }),
        ])
    )
    const start = playerSpawn(navigation, 1)
    for (const [kind, capacity, count] of [
        ['chest', CHEST_CAPACITY, 3],
        ['jar', storageCapacities.jar, 3],
        ['tub', storageCapacities.tub, 3],
        ['dresser', storageCapacities.dresser, 3],
        ['barrel', storageCapacities.barrel, 2],
        ['crate', storageCapacities.crate, 17],
    ] as const) {
        const id = `debug:storage:${kind}`
        const chest = chests.find((entry) => entry.id === id)
        assert(chest !== undefined)
        expect(chest).toMatchObject({ kind, itemCount: count, state: 'closed' })
        const tile = navigation.worldToTile(chest.position)
        expect(navigation.isSolidTile(tile)).toBe(kind !== 'chest')
        const approach = navigation.tileToWorld({
            x: tile.x,
            y: tile.y < 30 ? tile.y + 1 : tile.y - 1,
        })
        expect(navigation.findPathWorld(start, approach).at(-1)).toEqual(
            approach
        )
        const actor = new GameCharacter({
            id: 'storage-tester',
            nickname: 'Tester',
            archetype: 'human',
            controllerKind: 'network_player',
            spawnPosition: approach,
        })
        inventory.openChestById(actor, id, 1000)
        const open = inventory.containers.snapshot(actor, 1000)
        expect(open).toMatchObject({ kind, chestId: id, capacity })
        expect(open?.items).toHaveLength(count)
    }
    const suppliesId = 'debug:storage:cooking'
    const shopper = new GameCharacter({
        id: 'oven-tester',
        nickname: 'Oven Tester',
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: { x: 168, y: 472 },
    })
    inventory.openChestById(shopper, suppliesId, 1000)
    const opened = inventory.containers.snapshot(shopper, 1000)
    expect(opened).toMatchObject({
        chestId: suppliesId,
        capacity: storageCapacities.crate,
    })
    expect(
        opened?.items
            .filter(({ itemId }) => itemId === 'grain')
            .map(({ quantity }) => quantity)
    ).toEqual(Array(12).fill(9))
    const authoredSupplies = navigation.grid.containers?.find(
        ({ id }) => id === suppliesId
    )
    expect(authoredSupplies?.contents.map(({ itemId }) => itemId)).toEqual(
        expect.arrayContaining(['food', 'herbs', 'magical_herb', 'common_herb'])
    )
    const oven = maps
        .adventureData()
        .worldObjects?.find(({ kind }) => kind === 'oven')
    expect(oven).toMatchObject({
        id: `${CENTER_LOCATION_ID}:oven:bakery`,
        bounds: { x: 384, y: 96, width: 32, height: 16 },
    })
    const ovenApproach = { x: 392, y: 120 }
    expect(navigation.findPathWorld(start, ovenApproach).at(-1)).toEqual(
        ovenApproach
    )
})

it('publishes the debug hint sign but keeps the collapse definition server-only', () => {
    const { maps } = fixture()
    const id = 'dungeon-debug-deep'
    const [collapse] = maps.collapseDefinitions(id)
    const map = maps.asset(maps.epoch, id)
    assert(collapse !== undefined && map !== undefined)
    expect(collapse).toMatchObject({
        minimumWeightKg: 60,
        position: { x: 136, y: 296 },
        destinationLocationId: 'dungeon-debug-deep-floor-2',
        destination: { x: 136, y: 168 },
    })
    expect(maps.navigation(id).grid.solid[collapse.cell]).toBe(false)
    expect(map.body).toContain(`"${id}:collapse-sign"`)
    expect(map.body).not.toContain(`"${collapse.id}"`)
    expect(map.body).not.toContain('"minimumWeightKg"')
})

it('marks a reachable tile next to the fixed spikes with a localized warning', () => {
    const { maps } = fixture()
    const { locationId, tileX, tileY } = debugDungeonSpike
    const navigation = maps.navigation(locationId)
    const sign = maps
        .adventureData()
        .worldObjects?.find(({ id }) => id === `${locationId}:spike-warning`)
    assert(sign !== undefined)
    const { tileWidth, tileHeight } = navigation.grid
    expect(sign).toMatchObject({
        kind: 'sign',
        locationId,
        bounds: {
            x: (tileX - 1) * tileWidth,
            y: tileY * tileHeight,
            width: tileWidth,
            height: tileHeight,
        },
        nameMessage: { key: 'authored.map.debugSpikes.name' },
        textMessage: { key: 'authored.map.debugSpikes.text' },
    })
    const approach = navigation.grid.dungeonPassages?.[0]?.arrival
    assert(approach !== undefined)
    const signPosition = navigation.tileToWorld({ x: tileX - 1, y: tileY })
    expect(navigation.findPathWorld(approach, signPosition).at(-1)).toEqual(
        signPosition
    )
    expect(maps.asset(maps.epoch, locationId)?.body).not.toContain(
        `"${locationId}:spikes"`
    )
})
