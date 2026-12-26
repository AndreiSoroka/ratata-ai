import assert from 'node:assert/strict'
import test from 'node:test'

import {
    DUNGEON_MASONRY as masonry,
    DUNGEON_MASONRY_COLUMN_TILE,
    DUNGEON_MASONRY_FIRST_GID,
    DUNGEON_MASONRY_RAIL_TO_CAP,
} from '../contracts/src/dungeonMasonry.ts'
import {
    CENTER_LOCATION_ID,
    REGION_NAME,
    WESTERN_RUINS_LOCATION_ID,
    WORLD_LOCATION_DEFINITIONS,
} from '../contracts/src/world.ts'
import {
    DEBUG_COMBAT_CAVE_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
} from '../contracts/src/worldMapLabels.ts'
import {
    debugDungeonDefinitions,
    debugDungeonEntrance,
    generateDebugDungeonMap,
} from './generate-debug-dungeons.mjs'
import { generateDebugSurface } from './generate-debug-map.mjs'
import {
    addAlternateDungeonStairs,
    addDungeonShortcutStairs,
    alternateAscentGid,
    alternateStairGid,
    dungeonCrackedFloorGid,
    dungeonHoleGid,
    generateDungeonCollapses,
} from './generate-dungeon-collapses.mjs'
import {
    dungeonEncounterProfile,
    dungeonProfileBudgets,
    generateDungeonFloors,
    generateDungeonMap,
    generateDungeonRegion,
    minimumDungeonFloorCount,
    readDungeonFloorSize,
    readDungeonProfile,
    seededRoll,
} from './generate-dungeons.mjs'
import {
    dungeonFloorPointPlan,
    dungeonFloorPointReport,
    readDungeonFloorPointPlan,
} from './generate-dungeon-encounters.mjs'
import { generateDungeonFloorFeatures } from './generate-dungeon-features.mjs'
import { generateCity, generateWorldMap } from './generate-map.mjs'

const layer = (map, name) => map.layers.find((entry) => entry.name === name)
const property = (object, name) =>
    object.properties.find((entry) => entry.name === name)?.value
const cellAt = (map, x, y) =>
    Math.floor(x / 16) + Math.floor(y / 16) * map.width
const interactions = (map) => layer(map, 'World interactions')?.objects ?? []
const doorObjects = (map) =>
    interactions(map).filter(({ type }) => type === 'door')
const columnGid = DUNGEON_MASONRY_FIRST_GID + DUNGEON_MASONRY_COLUMN_TILE
const wallFaces = (gid) =>
    gid > DUNGEON_MASONRY_FIRST_GID
        ? (gid - DUNGEON_MASONRY_FIRST_GID) & (DUNGEON_MASONRY_RAIL_TO_CAP - 1)
        : 0
const hasWallFaces = (gid, faces) => (wallFaces(gid) & faces) === faces

function assertWallFaces(map, cell, faces) {
    const walls = layer(map, 'Dungeon walls').data
    const collision = layer(map, 'Collision').data
    const x = cell % map.width
    const y = Math.floor(cell / map.width)
    assert.equal(collision[cell], 1, `masonry at (${x},${y}) is solid`)
    assert.ok(
        hasWallFaces(walls[cell], faces),
        `masonry at (${x},${y}) exposes faces ${faces}: GID ${walls[cell]}`
    )
}

function connectedFloor(map, start, closed = new Set()) {
    const collision = layer(map, 'Collision').data
    assert.equal(collision[start], 0)
    const reachable = new Set([start])
    const queue = [start]
    for (const cell of queue) {
        const x = cell % map.width
        const y = Math.floor(cell / map.width)
        for (const [dx, dy] of [
            [0, 1],
            [0, -1],
            [1, 0],
            [-1, 0],
        ]) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height)
                continue
            const next = nx + ny * map.width
            if (collision[next] || closed.has(next) || reachable.has(next))
                continue
            queue.push(next)
            reachable.add(next)
        }
    }
    return reachable
}

const maximumRooms = { small: 5, medium: 7, large: 9 }
const minimumRooms = { small: 4, medium: 3, large: 2 }
const maximumFatZombies = { small: 1, medium: 2, large: 3 }

test('seeded floors can repeat encounter profiles while preferring a switch', () => {
    const sequence = (seed) =>
        [1, 2, 3, 4, 5].map((floor) =>
            dungeonEncounterProfile(seed, DEBUG_PROCEDURAL_CAVE_ID, floor)
        )
    assert.deepEqual(sequence('dungeon-9'), [
        'skeletons',
        'traps',
        'mixed',
        'traps',
        'mixed',
    ])
    let repeats = 0
    let switches = 0
    const first = new Set()
    for (let index = 0; index < 200; index++) {
        const [start, ...rest] = sequence(`encounter-sweep-${index}`)
        first.add(start)
        let previous = start
        for (const current of rest) {
            if (previous === current) repeats++
            else switches++
            previous = current
        }
    }
    assert.deepEqual([...first].sort(), ['mixed', 'skeletons', 'traps'])
    assert.ok(repeats > 0 && switches >= 4 * repeats)
})

test('depth changes skeleton demand and integer trap yield at the designed boundaries', () => {
    const depths = [1, 2, 3, 4, 5, 6]
    const plans = depths.map((floor) =>
        dungeonFloorPointPlan('mixed', 'large', floor, 2)
    )
    assert.deepEqual(
        plans.map(({ skeletons }) => skeletons),
        [7, 7, 8, 8, 9, 9]
    )
    assert.deepEqual(
        plans.map(({ mobPoints }) => mobPoints),
        [9, 9, 10, 10, 11, 11]
    )
    assert.deepEqual(
        plans.map(({ trapYieldPercent }) => trapYieldPercent),
        [100, 115, 130, 145, 160, 160]
    )
    assert.deepEqual(
        plans.map(({ targetTraps }) => targetTraps),
        [8, 10, 11, 12, 13, 13]
    )
    assert.deepEqual(
        plans.map(({ targetCollapses }) => targetCollapses),
        [2, 3, 3, 3, 3, 3]
    )
    assert.equal(
        dungeonFloorPointPlan('skeletons', 'small', 4).targetCollapses,
        2
    )
})

test('point reports charge only successful placements at the minimum integer spend', () => {
    const plan = dungeonFloorPointPlan('mixed', 'medium', 3, 1)
    assert.equal(plan.mobPoints, 7)
    assert.equal(plan.trapPoints, 5)
    assert.equal(plan.targetTraps, 7)
    assert.deepEqual(dungeonFloorPointReport(plan, 0, 0), {
        mobPoints: 7,
        spentMobPoints: 0,
        unusedMobPoints: 7,
        trapPoints: 5,
        spentTrapPoints: 0,
        unusedTrapPoints: 5,
        targetTraps: 7,
        placedTraps: 0,
        bonusPoints: 12,
        trapYieldPercent: 130,
    })
    for (const [actual, spent, unspent] of [
        [1, 1, 4],
        [6, 4, 1],
        [7, 5, 0],
    ]) {
        const report = dungeonFloorPointReport(plan, 7, actual)
        assert.equal(report.spentMobPoints, 7)
        assert.equal(report.spentTrapPoints, spent)
        assert.equal(report.unusedTrapPoints, unspent)
        assert.equal(report.bonusPoints, unspent)
    }
})

test('the deepest floor spends the collapse share on spike attempts', () => {
    const seed = 'ratata-debug'
    const dungeon = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const floors = generateDungeonFloors(dungeon).map((floor) => ({
        id: floor.id,
        map: generateDungeonMap(floor, seed, REGION_NAME),
    }))
    const { id, map } = floors.at(-1)
    const plan = readDungeonFloorPointPlan(map, seed)
    assert.ok(plan.targetCollapses > 0)
    const stone = layer(map, 'Stone floor').data
    const decorativeCracks = stone.flatMap((gid, index) =>
        gid === dungeonCrackedFloorGid ? [index] : []
    )
    assert.ok(decorativeCracks.length > 0)
    const features = generateDungeonFloorFeatures(floors, seed)
    assert.ok(features.collapses.every(({ locationId }) => locationId !== id))
    for (const cell of decorativeCracks)
        assert.equal(stone[cell], dungeonCrackedFloorGid)
    assert.equal(features.spikes.get(id).length, plan.targetTraps)
    assert.equal(features.pointReports.get(id).spentTrapPoints, plan.trapPoints)
})

test('places spikes in rooms and corridors without cutting routes between stairs', () => {
    const seed = 'dungeon-3'
    const dungeon = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const build = () => {
        const floors = generateDungeonFloors(dungeon, { seed }).map(
            (floor) => ({
                id: floor.id,
                map: generateDungeonMap(floor, seed, REGION_NAME),
            })
        )
        return { floors, features: generateDungeonFloorFeatures(floors, seed) }
    }
    const { floors, features } = build()
    assert.deepEqual(features, build().features)

    const { id, map } = floors[3]
    const rooms = layer(map, 'Dungeon rooms').objects
    const plates = features.spikes.get(id)
    const corridorPlates = plates.filter(
        ({ position: { x, y } }) =>
            !rooms.some(
                (room) =>
                    x >= room.x &&
                    x < room.x + room.width &&
                    y >= room.y &&
                    y < room.y + room.height
            )
    )
    assert.ok(
        corridorPlates.length > 0 && corridorPlates.length < plates.length
    )

    const blocked = new Set(plates.map(({ index }) => index))
    for (const collapse of features.collapses) {
        if (collapse.locationId === id) blocked.add(collapse.cell)
    }
    const passages = layer(map, 'Dungeon passages').objects
    const landings = passages.map((passage) =>
        cellAt(
            map,
            property(passage, 'arrivalX'),
            property(passage, 'arrivalY')
        )
    )
    assert.ok(landings.length > 1)
    const reachable = connectedFloor(map, landings[0], blocked)
    for (const cell of landings) {
        assert.ok(!blocked.has(cell) && reachable.has(cell))
    }
    assert.ok(
        layer(map, 'Collision').data.every(
            (solid, cell) => solid || blocked.has(cell) || reachable.has(cell)
        )
    )
})

test('authored dungeon fixtures do not use procedural point accounts', () => {
    const seed = 'fixed-points'
    const dungeons = debugDungeonDefinitions(CENTER_LOCATION_ID).filter(
        ({ id }) => id !== DEBUG_PROCEDURAL_CAVE_ID
    )
    const floors = dungeons.flatMap(generateDungeonFloors).map((floor) => ({
        id: floor.id,
        map: generateDebugDungeonMap(floor, seed, REGION_NAME),
    }))
    const spawns = (map) => layer(map, 'Dungeon spawns').objects
    const authored = floors.map(({ map }) => spawns(map).slice())
    const features = generateDungeonFloorFeatures(floors, seed, true)
    assert.equal(features.pointReports.size, 0)
    assert.deepEqual(
        floors.map(({ map }) => spawns(map)),
        authored
    )
})

test('procedural rooms usually favor compact layouts but can produce a floor full of halls', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const sizes = {
        small: [
            [3, 5],
            [6, 7],
            [8, 9],
        ],
        medium: [
            [5, 8],
            [9, 11],
            [12, 15],
        ],
        large: [
            [8, 12],
            [13, 19],
            [20, 30],
        ],
    }
    const samples = 160
    for (const [size, bands] of Object.entries(sizes)) {
        const [floor] = generateDungeonFloors({
            ...definition,
            size,
            floorCount: 1,
        })
        const counts = [0, 0, 0]
        let manyHalls = 0
        let noHalls = 0
        for (let index = 0; index < samples; index++) {
            const map = generateDungeonMap(
                floor,
                `room-sizes-${index}`,
                REGION_NAME
            )
            const rooms = layer(map, 'Dungeon rooms').objects
            const bySize = [0, 0, 0]
            assert.equal(rooms.length, maximumRooms[size])
            for (const { width, height } of rooms) {
                const band = bands.findIndex(([minimum, maximum]) =>
                    [width / 16, height / 16].every(
                        (side) => side >= minimum && side <= maximum
                    )
                )
                assert.notEqual(band, -1)
                bySize[band]++
                counts[band]++
            }
            if (bySize[2] > rooms.length / 2) manyHalls++
            if (bySize[2] === 0) noHalls++
        }
        assert.ok(counts[0] > counts[1] && counts[1] > counts[2], size)
        assert.ok(noHalls > 0, size)
        assert.ok(manyHalls > 0 && manyHalls < samples / 10, size)
    }
})

test('procedural floors draw physical sizes independently while retaining their cave tier', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const seed = 'dungeon-3'
    const sizes = ['medium', 'large', 'large', 'large', 'small']
    const floors = generateDungeonFloors(definition, { seed })
    assert.deepEqual(floors, generateDungeonFloors(definition, { seed }))
    assert.deepEqual(
        floors.map(({ floorSize }) => floorSize),
        sizes
    )
    const widths = { small: 42, medium: 69, large: 117 }
    for (const [index, floor] of floors.entries()) {
        const map = generateDungeonMap(floor, seed, REGION_NAME)
        const size = sizes[index]
        assert.equal(floor.size, 'large')
        assert.equal(property(map, 'dungeonSize'), 'large')
        assert.equal(property(map, 'dungeonFloorSize'), size)
        assert.equal(readDungeonFloorSize(map), size)
        assert.equal(map.width, widths[size])
        assert.equal(
            layer(map, 'Dungeon rooms').objects.length,
            maximumRooms[size]
        )
        const baseline = dungeonProfileBudgets(readDungeonProfile(map), size)
        const plan = readDungeonFloorPointPlan(map, seed)
        assert.equal(plan.trapPoints, baseline.spikes + baseline.collapses)
        assert.ok(plan.fatZombies <= maximumFatZombies[size])
    }
    assert.equal(
        readDungeonFloorSize({
            properties: [{ name: 'dungeonSize', value: 'medium' }],
        }),
        'medium'
    )
})

test('procedural depth limits and the original size survive the draw', () => {
    const dungeon = debugDungeonDefinitions(CENTER_LOCATION_ID).at(-1)
    const seed = 'fallback-floor-size'
    const cave = { ...dungeon, size: 'small', floorCount: 1 }
    assert.equal(minimumDungeonFloorCount('small'), 2)
    assert.deepEqual(
        generateDungeonFloors(cave, { seed }).map(
            ({ floorSize, floorCount }) => [floorSize, floorCount]
        ),
        [
            ['small', 2],
            ['small', 2],
        ]
    )
    assert.equal(generateDungeonFloors(cave).length, 1)

    for (const size of ['medium', 'large']) {
        assert.equal(minimumDungeonFloorCount(size), 1)
        const base = { ...dungeon, size, floorCount: 2 }
        const threshold = size === 'medium' ? 75 : 70
        let forcedIndex
        for (let index = 0; index < 100; index++) {
            const seed = `floor-fallback-${index}`
            const roll = seededRoll(`${seed}:${base.id}:floor-sizes`)
            const drawn = [roll(100), roll(100)]
            if (drawn.some((value) => value < threshold)) continue
            forcedIndex = roll(2)
            const floors = generateDungeonFloors(base, { seed })
            assert.equal(floors[forcedIndex].floorSize, size)
            assert.notEqual(floors[1 - forcedIndex].floorSize, size)
            const [onlyFloor] = generateDungeonFloors(
                { ...base, floorCount: 1 },
                { seed }
            )
            assert.equal(onlyFloor.floorSize, size)
            break
        }
        assert.notEqual(forcedIndex, undefined)
    }
})

test('the unchanged surface placement leads to one to five floors with independent connected room layouts', () => {
    const quantities = new Set()
    const locations = new Set()
    const variants = new Set()
    const depths = new Set()
    const counts = { small: new Set(), medium: new Set(), large: new Set() }
    const zombieCounts = {
        small: new Set(),
        medium: new Set(),
        large: new Set(),
    }
    const architecture = new Set()
    const adjacentSizes = new Set()
    const stairDirections = { up: new Set(), down: new Set() }
    const seeds = [
        ...Array.from({ length: 40 }, (_, index) => `dungeon-sweep-${index}`),
        'exit-north-18',
        'exit-north-139',
        'exit-north-315',
    ]
    for (const [index, seed] of seeds.entries()) {
        const definitions = generateDungeonRegion(
            seed,
            WORLD_LOCATION_DEFINITIONS
        )
        assert.deepEqual(
            generateDungeonRegion(seed, WORLD_LOCATION_DEFINITIONS),
            definitions
        )
        assert.equal(
            new Set(
                definitions.map((definition) => definition.surfaceLocationId)
            ).size,
            definitions.length
        )
        assert.equal(definitions[0].size, 'small')
        assert.equal(definitions[1].size, 'large')
        quantities.add(definitions.length)
        for (const definition of definitions) {
            locations.add(definition.surfaceLocationId)
            variants.add(definition.towerVariant)
            depths.add(definition.floorCount)
            const floors = generateDungeonFloors(definition, { seed })
            assert.equal(floors.length, definition.floorCount)
            assert.ok(
                floors.length >= minimumDungeonFloorCount(definition.size)
            )
            assert.ok(
                floors.some(({ floorSize }) => floorSize === definition.size)
            )
            for (const [index, floor] of floors.slice(1).entries()) {
                adjacentSizes.add(
                    `${floors[index].floorSize}:${floor.floorSize}`
                )
            }
            const maps = floors.map((floor) => {
                const map = generateDungeonMap(floor, seed, REGION_NAME)
                counts[floor.floorSize].add(checkOrdinaryFloor(map, floor))
                checkWallTorchMounts(map)
                for (const feature of checkArchitecture(map))
                    architecture.add(feature)
                for (const passage of layer(map, 'Dungeon passages').objects) {
                    const side = property(passage, 'entrySide')
                    if (side)
                        stairDirections[property(passage, 'direction')].add(
                            side
                        )
                }
                if (!index)
                    assert.deepEqual(
                        generateDungeonMap(floor, seed, REGION_NAME),
                        map
                    )
                return map
            })
            checkLinks(definition, maps)
            const initialSpawns = maps.map((map) =>
                layer(map, 'Dungeon spawns').objects.slice()
            )
            const placed = generateDungeonFloorFeatures(
                maps.map((map, floor) => ({ id: floors[floor].id, map })),
                seed
            )
            for (const [index, floor] of floors.entries()) {
                const map = maps[index]
                const initial = initialSpawns[index]
                const spawned = layer(map, 'Dungeon spawns').objects
                assert.deepEqual(spawned.slice(0, initial.length), initial)
                if (floor.floor === 1) assert.deepEqual(spawned, initial)
                else assert.ok(initial.length <= 1)
                zombieCounts[floor.floorSize].add(
                    checkFatZombieSpawns(map, floor)
                )
                checkEncounterPlacements(map, floor, placed, seed)
            }
        }
    }
    assert.deepEqual([...quantities].sort(), [2, 3, 4])
    assert.equal(locations.size, WORLD_LOCATION_DEFINITIONS.length)
    assert.deepEqual([...variants].sort(), [0, 1, 2])
    assert.deepEqual([...depths].sort(), [1, 2, 3, 4, 5])
    assert.equal(adjacentSizes.size, 9)
    for (const sides of Object.values(stairDirections))
        assert.deepEqual([...sides].sort(), ['east', 'north', 'south', 'west'])
    assert.deepEqual([...architecture].sort(), [
        'chamber',
        'column row',
        'corridor gate',
        'stairs behind gate',
    ])
    for (const [size, range] of Object.entries(counts)) {
        assert.deepEqual(
            [...range].sort(),
            Array.from(
                { length: maximumRooms[size] - minimumRooms[size] + 1 },
                (_, i) => i + minimumRooms[size]
            )
        )
        assert.deepEqual(
            [...zombieCounts[size]].sort(),
            Array.from({ length: maximumFatZombies[size] + 1 }, (_, i) => i)
        )
    }
})

function checkWallTorchMounts(map) {
    const walls = layer(map, 'Dungeon walls').data
    const collision = layer(map, 'Collision').data
    const furnishings = layer(map, 'Exit arch and wall torches').data
    const lights = layer(map, 'Dungeon lights').objects
    const secrets = layer(map, 'Dungeon secrets')?.objects ?? []
    const stages = secrets.flatMap((secret) =>
        JSON.parse(property(secret, 'tiles'))
    )
    const horizontalFace = (gid) => hasWallFaces(gid, masonry.horizontal)
    const litMounts = new Set()
    for (const [index, tile] of furnishings.entries()) {
        if (tile !== 3072 && tile !== 3073) continue
        assert.equal(collision[index], 1)
        assert.equal(collision[index - map.width], 1)
        assert.equal(collision[index + map.width], 0)
        assert.ok(horizontalFace(walls[index]))
        for (const change of stages) {
            if (change.index === index - map.width)
                assert.equal(change.solid, true)
            if (change.index !== index) continue
            assert.equal(change.solid, true)
            assert.ok(horizontalFace(change.wallGid))
        }
        if (tile === 3073) litMounts.add(index)
    }
    assert.equal(lights.length, litMounts.size)
    const torches = interactions(map).filter(
        ({ type }) => type === 'wall_torch'
    )
    assert.equal(torches.length, lights.length)
    for (const light of lights) {
        assert.equal(property(light, 'radius'), 64)
        assert.ok(litMounts.has(cellAt(map, light.x, light.y - 16)))
        const torch = torches.find(
            (object) =>
                property(object, 'interactionId') === property(light, 'torchId')
        )
        assert.ok(torch)
        assert.deepEqual([torch.x + 8, torch.y + 19], [light.x, light.y])
    }
    const springs = interactions(map).filter(
        (object) => property(object, 'waterSource') === 'spring'
    )
    assert.ok(springs.length <= 1)
    for (const spring of springs) {
        const mount = cellAt(map, spring.x, spring.y)
        assert.equal(spring.type, 'water')
        assert.equal(collision[mount], 1)
        assert.equal(collision[mount - map.width], 1)
        assert.equal(collision[mount + map.width], 0)
        assert.ok(collision[mount - 1] || collision[mount + 1])
        assert.ok(horizontalFace(walls[mount]))
        assert.equal(furnishings[mount], 2148)
        assert.equal(furnishings[mount + map.width], 2180)
        assert.ok(
            stages.every(
                (cell) =>
                    cell.index !== mount ||
                    (cell.solid && horizontalFace(cell.wallGid))
            )
        )
    }
}

function checkArchitecture(map) {
    const features = []
    const rooms = layer(map, 'Dungeon rooms').objects
    const [chamber] = layer(map, 'Dungeon chambers')?.objects ?? []
    const doors = doorObjects(map)
    const columns = layer(map, 'Depth props')?.objects ?? []
    const landings = layer(map, 'Dungeon passages').objects.map((passage) =>
        cellAt(
            map,
            property(passage, 'arrivalX'),
            property(passage, 'arrivalY')
        )
    )
    const collision = layer(map, 'Collision').data
    const floor = layer(map, 'Stone floor').data
    const walls = layer(map, 'Dungeon walls').data
    const surfaces = layer(map, 'Footstep surfaces').data
    const contains = (room, x, y) =>
        x >= room.x &&
        x < room.x + room.width &&
        y >= room.y &&
        y < room.y + room.height
    assert.ok(doors.length <= 2)
    if (chamber) {
        assert.ok(columns.length >= 2)
        assert.ok(
            columns.every((column) =>
                contains(chamber, column.x + 8, property(column, 'baseY'))
            )
        )
    }

    for (const door of doors) {
        assert.equal(door.type, 'door')
        assert.deepEqual(
            [door.width, door.height, door.x % 16, door.y % 16],
            [32, 16, 0, 0]
        )
        assert.equal(property(door, 'doorState'), 'closed')
        assert.equal(property(door, 'doorAppearance'), 'dungeon')
        const doorCell = cellAt(map, door.x, door.y)
        const threshold = new Set([doorCell, doorCell + 1])
        for (const cell of threshold) {
            for (const approach of [cell - map.width, cell, cell + map.width]) {
                assert.equal(collision[approach], 0)
                assert.ok(floor[approach] && surfaces[approach])
            }
        }
        assert.ok(collision[doorCell - 1] && collision[doorCell + 2])
        const closed = connectedFloor(map, landings[0], threshold)
        const chamberDoor =
            chamber &&
            door.y === chamber.y + chamber.height &&
            door.x >= chamber.x &&
            door.x + door.width <= chamber.x + chamber.width
        if (chamberDoor) {
            features.push('chamber')
            assert.ok(landings.every((cell) => closed.has(cell)))
            assert.ok(!closed.has(cellAt(map, chamber.x, chamber.y)))
            assert.ok(
                rooms.some(
                    (room) =>
                        contains(
                            room,
                            chamber.x - 3 * 16,
                            chamber.y - 3 * 16
                        ) &&
                        contains(
                            room,
                            chamber.x + chamber.width + 3 * 16 - 1,
                            chamber.y + chamber.height + 3 * 16 - 1
                        )
                )
            )
            for (let y = chamber.y - 16; y <= door.y; y += 16) {
                for (
                    let x = chamber.x - 16;
                    x <= chamber.x + chamber.width;
                    x += 16
                ) {
                    if (contains(chamber, x, y)) continue
                    const cell = cellAt(map, x, y)
                    if (!threshold.has(cell)) assert.equal(collision[cell], 1)
                }
            }
        } else {
            features.push('corridor gate')
            assert.ok(!rooms.some((room) => contains(room, door.x, door.y)))
            for (const jamb of [doorCell - 1, doorCell + 2]) {
                assert.equal(wallFaces(walls[jamb]), masonry.horizontal)
                for (const approach of [jamb - map.width, jamb + map.width]) {
                    assert.equal(collision[approach], 0)
                    assert.ok(floor[approach] && surfaces[approach])
                }
            }
            for (const cell of threshold) assert.equal(walls[cell], 0)
            assert.notEqual(
                closed.has(doorCell - map.width),
                closed.has(doorCell + map.width)
            )
            assert.ok(
                closed.size < collision.filter((cell) => !cell).length - 2
            )
            if (!landings.every((cell) => closed.has(cell)))
                features.push('stairs behind gate')
        }
    }

    if (columns.length) {
        features.push('column row')
        assert.ok(columns.length >= 2 && columns.length <= 4)
        const spawns = layer(map, 'Dungeon spawns').objects
        for (const [index, column] of columns.entries()) {
            assert.equal(column.name, 'dungeon-column')
            assert.equal(column.type, 'depth_prop')
            assert.deepEqual([column.width, column.height], [16, 48])
            assert.deepEqual(
                JSON.parse(property(column, 'tiles')),
                [2213, 2245, 2277]
            )
            assert.equal(property(column, 'columns'), 1)
            const baseY = property(column, 'baseY')
            assert.equal(baseY, column.y + 36)
            assert.equal(baseY % 16, 8)
            assert.equal(column.y, columns[0].y)
            assert.equal(column.x, columns[0].x + index * 32)
            const base = cellAt(map, column.x + 8, baseY)
            assert.equal(collision[base], 1)
            assert.ok(floor[base])
            assert.equal(walls[base], 0)
            assert.equal(surfaces[base], 0)
            for (const cell of [base - map.width, base - map.width * 2]) {
                assert.equal(collision[cell], 0)
                assert.ok(floor[cell] && surfaces[cell])
            }
            assert.ok(!landings.includes(base))
            assert.ok(spawns.every(({ x, y }) => cellAt(map, x, y) !== base))
        }
    }
    return features
}

function checkOrdinaryFloor(map, floor) {
    assert.equal(property(map, 'dungeon'), true)
    assert.equal(property(map, 'dungeonFloor'), floor.floor)
    assert.equal(property(map, 'dungeonFloorCount'), floor.floorCount)
    const profile = readDungeonProfile(map)
    assert.ok(profile)
    assert.equal(property(map, 'generationVersion'), 7)
    const size = floor.floorSize
    assert.equal(property(map, 'dungeonSize'), floor.size)
    assert.equal(readDungeonFloorSize(map), size)
    const passages = layer(map, 'Dungeon passages').objects
    const [first] = passages
    const reachable = connectedFloor(
        map,
        cellAt(map, property(first, 'arrivalX'), property(first, 'arrivalY'))
    )
    assert.equal(
        reachable.size,
        layer(map, 'Collision').data.filter((tile) => tile === 0).length
    )
    const rooms = layer(map, 'Dungeon rooms').objects
    assert.ok(
        rooms.length >=
            (profile === 'skeletons' && size === 'small'
                ? 5
                : minimumRooms[size]) && rooms.length <= maximumRooms[size]
    )
    assert.ok(
        rooms.every(({ width, height }) =>
            [width, height].every((size) => size >= 3 * 16 && size <= 30 * 16)
        )
    )
    for (const passage of passages) {
        checkStair(map, passage, reachable, floor.floor === 1)
        const x = property(passage, 'arrivalX')
        const y = property(passage, 'arrivalY')
        const room = rooms.find(
            (room) =>
                x >= room.x &&
                x < room.x + room.width &&
                y >= room.y &&
                y < room.y + room.height
        )
        assert.ok(room)
    }
    const lights = layer(map, 'Dungeon lights').objects
    const safeFromStairs = (point, distance) =>
        passages.every(
            (passage) =>
                Math.hypot(
                    point.x - property(passage, 'arrivalX'),
                    point.y - property(passage, 'arrivalY')
                ) > distance
        )
    assert.ok(
        lights.every(
            (light) =>
                reachable.has(cellAt(map, light.x, light.y)) &&
                safeFromStairs(light, property(light, 'radius'))
        )
    )
    const skeletons = layer(map, 'Dungeon spawns').objects.filter(
        ({ type }) => type === 'skeleton'
    )
    assert.ok(
        skeletons.length > 0 &&
            skeletons.length <= dungeonProfileBudgets(profile, size).skeletons
    )
    assert.ok(
        skeletons.every((spawn, index) => {
            const cell = cellAt(map, spawn.x, spawn.y)
            return (
                reachable.has(cell) &&
                safeFromStairs(spawn, 6 * 16) &&
                layer(map, 'Exit arch and wall torches').data[cell] === 0 &&
                skeletons
                    .slice(0, index)
                    .every(
                        ({ x, y }) => Math.hypot(spawn.x - x, spawn.y - y) > 32
                    )
            )
        })
    )
    return rooms.length
}

function checkFatZombieSpawns(map, floor) {
    const spawns = layer(map, 'Dungeon spawns').objects
    const zombies = spawns.filter(({ type }) => type === 'fat_zombie')
    const skeletons = spawns.filter(({ type }) => type === 'skeleton')
    assert.equal(spawns.length, zombies.length + skeletons.length)
    assert.ok(
        zombies.length <=
            (floor.floor > 1 && readDungeonProfile(map) === 'mixed'
                ? maximumFatZombies[floor.floorSize]
                : 0)
    )
    const rooms = layer(map, 'Dungeon rooms').objects
    const stairs = layer(map, 'Dungeon passages')
        .objects.filter((passage) => property(passage, 'alternate') !== true)
        .map((passage) => ({
            x: property(passage, 'arrivalX'),
            y: property(passage, 'arrivalY'),
        }))
    const secretDoor = layer(map, 'Dungeon secrets')?.objects[0]
    const collision = layer(map, 'Collision').data
    const occupiedRooms = new Set()
    for (const [index, { x, y }] of zombies.entries()) {
        const room = rooms.find(
            (room) =>
                x >= room.x + 16 &&
                x < room.x + room.width - 16 &&
                y >= room.y + 16 &&
                y < room.y + room.height - 16
        )
        assert.ok(room && !occupiedRooms.has(room))
        occupiedRooms.add(room)
        assert.equal(collision[cellAt(map, x, y)], 0)
        assert.ok(
            stairs.every((stair) => Math.hypot(x - stair.x, y - stair.y) > 96)
        )
        assert.ok(
            [...skeletons, ...zombies.slice(0, index)].every(
                (actor) => Math.hypot(x - actor.x, y - actor.y) > 32
            )
        )
        if (secretDoor)
            assert.ok(Math.hypot(x - secretDoor.x, y - secretDoor.y) > 48)
    }
    return zombies.length
}

function checkEncounterPlacements(map, floor, features, seed) {
    const plan = readDungeonFloorPointPlan(map, seed)
    const spawns = layer(map, 'Dungeon spawns').objects
    const collisions = layer(map, 'Collision').data
    const skeletons = spawns.filter(({ type }) => type === 'skeleton')
    assert.ok(skeletons.length <= plan.skeletons)
    assert.ok(spawns.length - skeletons.length <= plan.fatZombies)
    const ids = map.layers.flatMap(({ objects = [] }) =>
        objects.map(({ id }) => id)
    )
    assert.equal(new Set(ids).size, ids.length)
    assert.ok(Math.max(...ids) < map.nextobjectid)
    const plates = features.spikes.get(floor.id)
    const holes = features.collapses.filter(
        ({ locationId }) => locationId === floor.id
    )
    const stone = layer(map, 'Stone floor').data
    for (const { cell } of holes)
        assert.equal(
            stone[cell],
            dungeonCrackedFloorGid,
            `${seed} ${floor.id} ${cell}`
        )
    const landings = features.collapses.filter(
        ({ destinationLocationId }) => destinationLocationId === floor.id
    )
    const passages = layer(map, 'Dungeon passages').objects
    const unavailable = new Set([
        ...plates.map(({ index }) => index),
        ...holes.map(({ cell }) => cell),
        ...landings.map(({ destination: { x, y } }) => cellAt(map, x, y)),
        ...passages.map(({ x, y }) => cellAt(map, x, y)),
        ...passages.map((passage) =>
            cellAt(
                map,
                property(passage, 'arrivalX'),
                property(passage, 'arrivalY')
            )
        ),
    ])
    for (const [index, spawn] of spawns.entries()) {
        const cell = cellAt(map, spawn.x, spawn.y)
        assert.equal(collisions[cell], 0)
        assert.ok(!unavailable.has(cell))
        assert.ok(
            spawns
                .slice(0, index)
                .every(({ x, y }) => Math.hypot(spawn.x - x, spawn.y - y) > 32)
        )
    }
    const trapCount = plates.length + holes.length
    assert.ok(trapCount <= plan.targetTraps)
    if (floor.floor === floor.floorCount) assert.equal(holes.length, 0)
    assert.deepEqual(
        features.pointReports.get(floor.id),
        dungeonFloorPointReport(plan, spawns.length, trapCount)
    )
}

test('second floors fund fat zombies using the seeded extra quota even when placement exhausts', () => {
    for (const [seed, expected] of [
        ['dungeon-9', 1],
        ['room-sizes-257', 0],
    ]) {
        const [dungeon] = generateDungeonRegion(
            seed,
            WORLD_LOCATION_DEFINITIONS
        )
        const floors = generateDungeonFloors(dungeon)
        const maps = floors.map((floor) => ({
            id: floor.id,
            map: generateDungeonMap(floor, seed, REGION_NAME),
        }))
        const floor = floors[1]
        const { map } = maps[1]
        assert.equal(layer(map, 'Dungeon spawns').objects.length, 1)
        const { pointReports } = generateDungeonFloorFeatures(maps, seed)
        assert.equal(readDungeonProfile(map), 'mixed')
        assert.equal(checkFatZombieSpawns(map, floor), expected)
        assert.equal(pointReports.get(floor.id).mobPoints, 4)
    }
})

function checkStair(map, passage, reachable, firstFloor) {
    const up = property(passage, 'direction') === 'up'
    const side = property(passage, 'entrySide')
    if (side) {
        checkWideStair(map, passage, reachable, side)
        return
    }
    const outward = up ? -map.width : map.width
    const arrivalX = property(passage, 'arrivalX')
    const arrivalY = property(passage, 'arrivalY')
    const left = cellAt(map, passage.x - 8, passage.y)
    const right = left + 1
    assert.equal(passage.x % 16, 0)
    assert.equal(arrivalX, passage.x)
    assert.equal(arrivalY - passage.y, up ? 16 : -16)
    assert.equal(up && firstFloor, true)
    assert.equal(property(passage, 'triggerRadius'), 12)
    const floor = layer(map, 'Stone floor').data
    const walls = layer(map, 'Dungeon walls').data
    const furnishings = layer(map, 'Exit arch and wall torches').data
    const surfaces = layer(map, 'Footstep surfaces').data
    const collision = layer(map, 'Collision').data
    assert.ok(walls[left - 1] || walls[right + 1])
    assert.ok(map.tilesets.some(({ firstgid }) => firstgid === 3157))
    assert.deepEqual(
        [
            furnishings[left + outward],
            furnishings[right + outward],
            furnishings[left],
            furnishings[right],
        ],
        [3157, 3158, 3159, 3160]
    )
    for (const [cell, adjacent, side] of [
        [left, -1, masonry.west],
        [right, 1, masonry.east],
    ]) {
        for (const row of [cell, cell - outward, cell + outward]) {
            assert.ok(reachable.has(row))
            assert.equal(surfaces[row], 2177)
        }
        assert.equal(floor[cell], 0)
        assert.equal(wallFaces(walls[cell]), masonry.horizontal)
        assert.equal(floor[cell + outward], 0)
        const inner = cell + outward
        const sideRail = collision[inner + adjacent] === 0 ? side : 0
        assert.equal(wallFaces(walls[inner]), sideRail)
        const backing = cell + 2 * outward
        assert.equal(floor[backing], 0)
        assert.equal(collision[backing], 1)
        const nearbyFaces =
            (collision[backing + outward] === 0 ? masonry.horizontal : 0) |
            (collision[backing - 1] === 0 ? masonry.west : 0) |
            (collision[backing + 1] === 0 ? masonry.east : 0)
        const cardinalWall = masonry.horizontal | masonry.west | masonry.east
        assert.equal(wallFaces(walls[backing]) & cardinalWall, nearbyFaces)
        assert.notEqual(floor[cell - outward], 0)
    }
    for (const [jamb, innerBorder] of [
        [left - 1, masonry.east],
        [right + 1, masonry.west],
    ]) {
        assert.equal(wallFaces(walls[jamb]) & innerBorder, 0)
        assert.equal(wallFaces(walls[jamb + outward]) & innerBorder, 0)
    }
}

function checkWideStair(map, passage, reachable, side) {
    const velocities = {
        north: [0, 1],
        east: [-1, 0],
        south: [0, -1],
        west: [1, 0],
    }
    const [dx, dy] = velocities[side]
    const { x, y } = passage
    assert.equal(property(passage, 'arrivalX'), x - dx * 16)
    assert.equal(property(passage, 'arrivalY'), y - dy * 16)
    const acrossX = Math.abs(dy) * 16
    const acrossY = Math.abs(dx) * 16
    const cell = (across, row) =>
        cellAt(
            map,
            x + (across - 0.5) * acrossX + dx * row * 16,
            y + (across - 0.5) * acrossY + dy * row * 16
        )
    const arch = [cell(0, 0), cell(1, 0), cell(0, 1), cell(1, 1)].sort(
        (a, b) => a - b
    )
    const origin = arch[0]
    const trigger = property(passage, 'triggerX')
    assert.equal(trigger, (origin % map.width) * 16)
    assert.equal(
        property(passage, 'triggerY'),
        Math.floor(origin / map.width) * 16
    )
    assert.equal(property(passage, 'triggerWidth'), 32)
    assert.equal(property(passage, 'triggerHeight'), 32)
    assert.equal(property(passage, 'triggerRadius'), undefined)

    const up = property(passage, 'direction') === 'up'
    const atlas = up ? 3392 : 3200
    const stride = up ? 8 : 16
    const base = atlas + 8 + 2 * Object.keys(velocities).indexOf(side)
    const floor = layer(map, 'Stone floor').data
    const walls = layer(map, 'Dungeon walls').data
    const tileset = map.tilesets.find(({ firstgid }) => firstgid === atlas)
    assert.equal(
        tileset?.source,
        up
            ? 'tilesets/Novogorod/dungeon-wide-ascents.json'
            : 'tilesets/Novogorod/dungeon-wide-stairs.json'
    )
    assert.deepEqual(
        map.tilesets,
        map.tilesets.slice().sort((a, b) => a.firstgid - b.firstgid)
    )
    const furnishings = layer(map, 'Exit arch and wall torches').data
    const surfaces = layer(map, 'Footstep surfaces').data
    const collision = layer(map, 'Collision').data
    const flanks = dx
        ? [masonry.horizontal, masonry.horizontal]
        : [masonry.east, masonry.west]
    const rear = dx
        ? dx < 0
            ? masonry.east
            : masonry.west
        : masonry.horizontal
    const enclosure = [
        [cell(-1, 0), flanks[0]],
        [cell(-1, 1), flanks[0]],
        [cell(2, 0), flanks[1]],
        [cell(2, 1), flanks[1]],
        [cell(0, 2), rear],
        [cell(1, 2), rear],
    ]
    assert.deepEqual(
        arch.map((index) => furnishings[index]),
        [base, base + 1, base + stride, base + stride + 1]
    )
    if (dx) {
        const wall = origin - map.width
        assert.deepEqual(
            furnishings.slice(wall, wall + 2),
            up ? [base - stride, base - stride + 1] : [0, 0]
        )
    }
    for (const index of arch) {
        assert.equal(floor[index], 0)
        assert.equal(collision[index], 0)
    }
    for (const index of [cell(0, -1), cell(1, -1), ...arch]) {
        assert.ok(reachable.has(index))
        assert.equal(surfaces[index], 2177)
    }
    for (const [index, faces] of enclosure) assertWallFaces(map, index, faces)
    for (const index of arch) assert.equal(walls[index], 0)
    for (const secret of layer(map, 'Dungeon secrets')?.objects ?? [])
        assert.ok(
            JSON.parse(property(secret, 'tiles')).every(
                (change) =>
                    change.solid ||
                    enclosure.every(([index]) => index !== change.index)
            )
        )
}

function checkLinks(definition, maps) {
    for (const [index, map] of maps.entries()) {
        const passages = layer(map, 'Dungeon passages').objects.filter(
            (object) => !property(object, 'alternate')
        )
        assert.equal(passages.length, index < maps.length - 1 ? 2 : 1)
        for (const link of passages) {
            const up = property(link, 'direction') === 'up'
            const destination = maps[index + (up ? -1 : 1)]
            if (destination === undefined) {
                assert.equal(index, 0)
                assert.equal(
                    property(link, 'destinationLocationId'),
                    definition.surfaceLocationId
                )
                assert.equal(
                    property(link, 'destinationPassageId'),
                    `${definition.id}:entrance`
                )
                continue
            }
            assert.equal(
                property(link, 'destinationLocationId'),
                property(destination, 'locationId')
            )
            const reverse = layer(destination, 'Dungeon passages').objects.find(
                (passage) =>
                    property(passage, 'id') ===
                    property(link, 'destinationPassageId')
            )
            assert.ok(reverse)
            assert.equal(
                property(reverse, 'destinationPassageId'),
                property(link, 'id')
            )
            assert.equal(
                property(reverse, 'destinationLocationId'),
                property(map, 'locationId')
            )
            assert.equal(property(reverse, 'direction'), up ? 'down' : 'up')
        }
    }
}

test('the fixed wide descent joins both side rails to the horizontal room wall', () => {
    const [, definition] = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const [floor] = generateDungeonFloors(definition)
    const map = generateDebugDungeonMap(floor, 'loot-0', REGION_NAME)
    const downstairs = layer(map, 'Dungeon passages').objects.find(
        (passage) => property(passage, 'direction') === 'down'
    )
    assert.equal(property(downstairs, 'entrySide'), 'north')
    const { horizontal, east, west } = masonry
    const leftStep = cellAt(map, downstairs.x - 8, downstairs.y)
    assertWallFaces(map, leftStep - 2, horizontal)
    assertWallFaces(map, leftStep - 1, horizontal | east)
    assertWallFaces(map, leftStep + 2, horizontal | west)
    assertWallFaces(map, leftStep + 3, horizontal)
    checkWideStair(
        map,
        downstairs,
        connectedFloor(
            map,
            cellAt(
                map,
                property(downstairs, 'arrivalX'),
                property(downstairs, 'arrivalY')
            )
        ),
        'north'
    )
})

test('east and west stair recesses use the same masonry around the open mouth', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const [, eastFloor, westFloor] = generateDungeonFloors(definition)
    const layersForStair = (floor, seed, side, direction) => {
        const map = generateDebugDungeonMap(floor, seed, REGION_NAME)
        const passage = layer(map, 'Dungeon passages').objects.find(
            (passage) =>
                property(passage, 'entrySide') === side &&
                property(passage, 'direction') === direction
        )
        assert.ok(passage)
        const left = property(passage, 'triggerX')
        const top = property(passage, 'triggerY')
        const row = (name, offset) => {
            const start = cellAt(map, left - 16, top + offset * 16)
            return layer(map, name).data.slice(start, start + 4)
        }
        return { row, map, passage }
    }

    const east = layersForStair(eastFloor, 'masonry-layout-1', 'east', 'up')
    assert.deepEqual(east.row('Collision', 1), [1, 0, 0, 0])
    assert.deepEqual(east.row('Collision', 2), [1, 1, 1, 0])
    assert.deepEqual(east.row('Collision', 3), [0, 0, 0, 0])

    const west = layersForStair(westFloor, 'masonry-layout-0', 'west', 'down')
    assert.deepEqual(west.row('Collision', 1), [0, 0, 0, 1])
    assert.deepEqual(west.row('Collision', 2), [0, 1, 1, 1])
    for (const { map, passage } of [east, west]) {
        const reachable = connectedFloor(
            map,
            cellAt(
                map,
                property(passage, 'arrivalX'),
                property(passage, 'arrivalY')
            )
        )
        checkWideStair(map, passage, reachable, property(passage, 'entrySide'))
        assert.equal(layer(map, 'Dungeon stair coping'), undefined)
    }

    // The lower east flank is a one-cell wall between steps and ordinary floor.
    // Its straight masonry matches the one-sided upper flank.
    assert.equal(
        east.row('Dungeon walls', -1)[1],
        east.row('Dungeon walls', 2)[1]
    )
})

test('exposed rails at a lateral stair facade end at the cap in either direction', () => {
    const dungeon = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    for (const [seed, side, expectedX] of [
        ['1', 'east', 28],
        ['masonry-stair-cap-5', 'west', 11],
    ]) {
        const [, , , floor] = generateDungeonFloors(
            { ...dungeon, size: 'small', floorCount: 4 },
            { seed }
        )
        const map = generateDungeonMap(floor, seed, REGION_NAME)
        const [stair] = layer(map, 'Dungeon passages').objects
        assert.equal(property(stair, 'entrySide'), side)
        const x = property(stair, 'triggerX') / 16 + Number(side === 'east')
        const y = property(stair, 'triggerY') / 16 + 2
        assert.deepEqual([x, y], [expectedX, 49])
        const cell = y * map.width + x
        const direction = side === 'east' ? 1 : -1
        const collision = layer(map, 'Collision').data
        assert.deepEqual(
            [
                cell - map.width,
                cell + direction,
                cell,
                cell - direction,
                cell + map.width,
            ].map((index) => collision[index]),
            [0, 0, 1, 1, 0]
        )
        assert.ok(
            layer(map, 'Exit arch and wall torches').data[cell - map.width] >=
                3200
        )
        const rail = side === 'east' ? masonry.east : masonry.west
        assert.equal(
            layer(map, 'Dungeon walls').data[cell],
            DUNGEON_MASONRY_FIRST_GID +
                masonry.horizontal +
                rail +
                DUNGEON_MASONRY_RAIL_TO_CAP
        )
    }
})

test('a wide ascent joins both rails to the rear masonry', () => {
    const [, definition] = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const [, floor] = generateDungeonFloors(definition)
    const map = generateDebugDungeonMap(floor, 'loot-0', REGION_NAME)
    const [upstairs] = layer(map, 'Dungeon passages').objects
    const collision = layer(map, 'Collision').data
    const rear = cellAt(map, upstairs.x - 8, upstairs.y) - 2 * map.width
    assertWallFaces(map, rear, masonry.horizontal)
    assertWallFaces(map, rear + 1, masonry.horizontal)
    assert.deepEqual(collision.slice(rear - 1, rear + 3), [1, 1, 1, 1])
    for (const row of [1, 2]) {
        assertWallFaces(map, rear + row * map.width - 1, masonry.east)
        assertWallFaces(map, rear + row * map.width + 2, masonry.west)
    }
})

test('the cave uses one horizontal wall tile on both sides and full-height side rails', () => {
    const [, definition] = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const [floor] = generateDungeonFloors(definition)
    const map = generateDebugDungeonMap(floor, 'loot-0', REGION_NAME)
    const [room] = layer(map, 'Dungeon rooms').objects
    const walls = layer(map, 'Dungeon walls').data
    const bottom = room.y + room.height
    for (const [x, face] of [
        [room.x - 16, masonry.east],
        [room.x + room.width, masonry.west],
    ]) {
        for (let y = room.y; y < bottom; y += 16) {
            const cell = cellAt(map, x, y)
            assertWallFaces(map, cell, face)
            assert.equal(wallFaces(walls[cell]), face)
        }
    }
    const topWall = cellAt(map, room.x + 16, room.y - 16)
    const bottomWall = cellAt(map, room.x + 16, bottom)
    assertWallFaces(map, topWall, masonry.horizontal)
    assertWallFaces(map, bottomWall, masonry.horizontal)
    assert.equal(walls[topWall], walls[bottomWall])
    for (const [x, y, corner] of [
        [room.x - 16, room.y - 16, masonry.southEast],
        [room.x + room.width, room.y - 16, masonry.southWest],
        [room.x - 16, bottom, masonry.northEast],
        [room.x + room.width, bottom, masonry.northWest],
    ]) {
        const cell = cellAt(map, x, y)
        assertWallFaces(map, cell, corner)
        assert.equal(wallFaces(walls[cell]), corner)
    }
})

test('only an isolated four-sided block becomes a column with a stone floor underneath', () => {
    const [cave] = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const [floor] = generateDungeonFloors(cave)
    const map = generateDungeonMap(floor, 'wall-island', REGION_NAME, {
        width: 22,
        height: 22,
        rooms: [{ x: 4, y: 6, width: 12, height: 5, centerX: 10, centerY: 8 }],
        corridors: [
            { x: 4, y: 11, width: 3, height: 1 },
            { x: 8, y: 11, width: 8, height: 1 },
            { x: 4, y: 12, width: 12, height: 3 },
            { x: 4, y: 15, width: 8, height: 3 },
            { x: 13, y: 15, width: 3, height: 3 },
        ],
    })
    const isolated = 11 * map.width + 7
    const wallEnd = 15 * map.width + 12
    const walls = layer(map, 'Dungeon walls').data
    const solid = layer(map, 'Collision').data
    const stone = layer(map, 'Stone floor').data
    assert.equal(walls[isolated], columnGid)
    assert.equal(stone[isolated], 2177)
    assert.equal(solid[isolated], 1)
    assert.equal(layer(map, 'Footstep surfaces').data[isolated], 0)
    assertWallFaces(
        map,
        wallEnd,
        masonry.horizontal | masonry.east | masonry.west
    )
    assert.equal(stone[wallEnd], 0)
})

test('debug caves have fixed floors, marked final passages, and seed-dependent treasure only', () => {
    const definitions = debugDungeonDefinitions(CENTER_LOCATION_ID).filter(
        ({ id }) =>
            id !== DEBUG_COMBAT_CAVE_ID && id !== DEBUG_PROCEDURAL_CAVE_ID
    )
    assert.deepEqual(
        definitions.map(({ floorCount }) => floorCount),
        [1, 2, 3]
    )
    for (const [index, definition] of definitions.entries()) {
        const entrance = debugDungeonEntrance(
            definition,
            4 + index * 8,
            3,
            index
        )
        const floors = generateDungeonFloors(definition)
        const maps = floors.map((floor) =>
            generateDebugDungeonMap(floor, 'loot-0', REGION_NAME)
        )
        checkLinks(definition, maps)
        const [exit] = layer(maps[0], 'Dungeon passages').objects
        assert.equal(
            property(entrance, 'destinationPassageId'),
            property(exit, 'id')
        )
        assert.equal(
            property(exit, 'destinationPassageId'),
            property(entrance, 'id')
        )
        for (const [floorIndex, floor] of floors.entries()) {
            const map = maps[floorIndex]
            checkWallTorchMounts(map)
            const spring = interactions(map).find(
                (object) => property(object, 'waterSource') === 'spring'
            )
            if (floor.id === 'dungeon-debug-shallow') {
                assert.deepEqual([spring.x, spring.y], [19 * 16, 13 * 16])
                assert.equal(
                    property(spring, 'interactionId'),
                    `${floor.id}:water:spring:19:13`
                )
            } else assert.equal(spring, undefined)
            const [upstairs] = layer(map, 'Dungeon passages').objects
            const walls = layer(map, 'Dungeon walls').data
            const left = cellAt(map, upstairs.x - 8, upstairs.y)
            const outer = left - map.width
            if (floor.floor === 1) {
                assert.deepEqual(walls.slice(outer, outer + 2), [0, 0])
                assertWallFaces(map, left - 1, masonry.horizontal)
                assertWallFaces(map, left + 2, masonry.horizontal)
            } else {
                assert.equal(property(upstairs, 'entrySide'), 'south')
                checkWideStair(
                    map,
                    upstairs,
                    connectedFloor(
                        map,
                        cellAt(
                            map,
                            property(upstairs, 'arrivalX'),
                            property(upstairs, 'arrivalY')
                        )
                    ),
                    'south'
                )
            }
            assert.equal(map.width, 25)
            assert.equal(map.height, 25)
            assert.equal(
                layer(map, 'Dungeon rooms').objects.length,
                floor.floor === 2 ? 2 : 1
            )
            assert.equal(layer(map, 'Dungeon chambers'), undefined)
            assert.equal(layer(map, 'Depth props'), undefined)
            assert.deepEqual(
                map,
                generateDebugDungeonMap(floor, 'loot-0', REGION_NAME)
            )
            const otherLoot = generateDebugDungeonMap(
                floor,
                'loot-2',
                REGION_NAME
            )
            if (floorIndex !== maps.length - 1) {
                assert.equal(layer(map, 'Dungeon secrets'), undefined)
                assert.deepEqual(map, otherLoot)
                continue
            }
            const secrets = layer(map, 'Dungeon secrets').objects
            const [secret] = secrets
            const sign = interactions(map).find(({ type }) => type === 'sign')
            assert.equal(secrets.length, 1)
            assert.equal(sign.name, 'Тут скрытый проход')
            assert.equal(sign.type, 'sign')
            assert.equal(
                cellAt(map, sign.x, sign.y) - cellAt(map, secret.x, secret.y),
                map.width + 1
            )
            const otherSecret = layer(otherLoot, 'Dungeon secrets').objects[0]
            const chest = JSON.parse(property(secret, 'chest'))
            assert.notDeepEqual(
                chest.items,
                JSON.parse(property(otherSecret, 'chest')).items
            )
            for (const definition of [secret, otherSecret]) {
                const chest = definition.properties.find(
                    ({ name }) => name === 'chest'
                )
                const { x, y } = JSON.parse(chest.value)
                chest.value = JSON.stringify({ x, y })
            }
            assert.deepEqual(map, otherLoot)
            secret.properties.find(({ name }) => name === 'chest').value =
                JSON.stringify(chest)
            assert.equal(checkSecrets(map, secrets), 1)
        }
    }
})

test('the debug combat cave has four independently gated encounters and a surface exit', () => {
    const definitions = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const definition = definitions.find(({ id }) => id === DEBUG_COMBAT_CAVE_ID)
    assert.ok(definition)
    const surface = WORLD_LOCATION_DEFINITIONS.find(
        ({ id }) => id === CENTER_LOCATION_ID
    )
    assert.ok(surface)
    const hub = generateDebugSurface(surface, definitions, REGION_NAME)
    const entrances = layer(hub, 'Dungeon passages').objects
    assert.equal(entrances.length, 5)
    assert.equal(new Set(entrances.map(({ id }) => id)).size, entrances.length)
    for (const entrance of entrances) {
        checkTowerGround(hub, entrance)
        const reachable = connectedFloor(hub, cellAt(hub, 12 * 16, 13 * 16))
        assert.ok(reachable.has(cellAt(hub, entrance.x + 16, entrance.y - 32)))
        assert.ok(reachable.has(cellAt(hub, entrance.x, entrance.y)))
    }
    const entrance = entrances.find(
        (object) => property(object, 'destinationLocationId') === definition.id
    )
    assert.ok(entrance)
    const [floor] = generateDungeonFloors(definition)
    const map = generateDebugDungeonMap(floor, 'combat-cave', REGION_NAME)
    assert.deepEqual(map, generateDebugDungeonMap(floor, 'replay', REGION_NAME))
    assert.equal(definition.floorCount, 1)
    assert.equal(layer(map, 'Dungeon secrets'), undefined)
    const [exit] = layer(map, 'Dungeon passages').objects
    assert.equal(
        property(entrance, 'destinationPassageId'),
        property(exit, 'id')
    )
    assert.equal(
        property(exit, 'destinationPassageId'),
        property(entrance, 'id')
    )
    assert.equal(property(exit, 'destinationLocationId'), CENTER_LOCATION_ID)
    const start = cellAt(
        map,
        property(exit, 'arrivalX'),
        property(exit, 'arrivalY')
    )
    const spawns = layer(map, 'Dungeon spawns').objects
    assert.deepEqual(
        spawns.map(({ type }) => type),
        ['skeleton', 'fat_zombie', 'slime', 'unarmed_skeleton']
    )
    const doors = doorObjects(map)
    assert.equal(doors.length, spawns.length)
    const signs = interactions(map).filter(({ type }) => type === 'sign')
    assert.equal(signs.length, doors.length)
    assert.deepEqual(
        signs.map((sign) => property(sign, 'nameMessageKey')),
        [
            'authored.map.debugCombatCave.armedSkeletonDoor.name',
            'authored.map.debugCombatCave.fatZombieDoor.name',
            'authored.map.debugCombatCave.slimeDoor.name',
            'authored.map.debugCombatCave.unarmedSkeletonDoor.name',
        ]
    )
    const doorCells = doors.map((door, index) => {
        assert.equal(door.type, 'door')
        assert.equal(
            property(door, 'nameMessageKey'),
            'authored.map.dungeonDoor.name'
        )
        assert.equal(property(door, 'doorState'), 'closed')
        assert.equal(door.width, 32)
        assert.equal(door.height, 16)
        const sign = signs[index]
        assert.equal(sign.x, door.x - map.tilewidth)
        assert.equal(sign.y, door.y - map.tileheight)
        assert.equal(property(sign, 'action'), 'read')
        assert.equal(
            property(sign, 'textMessageKey'),
            property(sign, 'nameMessageKey')
        )
        assert.equal(
            layer(map, 'Exit arch and wall torches').data[
                cellAt(map, sign.x, sign.y)
            ],
            595
        )
        const cell = cellAt(map, door.x, door.y)
        return [cell, cell + 1]
    })
    const spawnCells = spawns.map(({ x, y }) => cellAt(map, x, y))
    const reachable = (closedDoors) =>
        connectedFloor(map, start, new Set(closedDoors.flat()))
    const hall = reachable(doorCells)
    assert.ok(signs.every(({ x, y }) => hall.has(cellAt(map, x, y))))
    assert.deepEqual(
        spawnCells.filter((cell) => hall.has(cell)),
        []
    )
    for (const [opened, cell] of spawnCells.entries()) {
        const floor = reachable(doorCells.filter((_, door) => door !== opened))
        assert.deepEqual(
            spawnCells.filter((cell) => floor.has(cell)),
            [cell]
        )
    }
    checkWallTorchMounts(map)
})

test('the fifth debug cave uses the ordinary generator at maximum depth and room count', () => {
    const definitions = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const definition = definitions.at(-1)
    assert.equal(definition.id, DEBUG_PROCEDURAL_CAVE_ID)
    assert.equal(definition.floorCount, 5)
    const surface = WORLD_LOCATION_DEFINITIONS.find(
        ({ id }) => id === CENTER_LOCATION_ID
    )
    const hub = generateDebugSurface(surface, definitions, REGION_NAME)
    const entrance = layer(hub, 'Dungeon passages').objects.at(-1)
    const sign = interactions(hub).find(
        (object) =>
            property(object, 'interactionId') === `debug:sign:${definition.id}`
    )
    assert.deepEqual([entrance.x, entrance.y], [584, 56])
    assert.equal(property(entrance, 'destinationLocationId'), definition.id)
    assert.equal(sign.name, 'Сгенерированная пещера')
    assert.equal(
        property(sign, 'textMessageKey'),
        'authored.map.debugProceduralCave.text'
    )

    const plans = ['ratata-debug', 'ratata-debug-other'].map((seed) => {
        const floors = generateDungeonFloors(definition, { seed })
        const maps = floors.map((floor) => {
            const map = generateDebugDungeonMap(floor, seed, REGION_NAME)
            assert.deepEqual(map, generateDungeonMap(floor, seed, REGION_NAME))
            assert.equal(
                checkOrdinaryFloor(map, floor),
                maximumRooms[floor.floorSize]
            )
            checkArchitecture(map)
            checkWallTorchMounts(map)
            return map
        })
        checkLinks(definition, maps)
        return maps.map((map) => layer(map, 'Dungeon rooms').objects)
    })
    assert.notDeepEqual(...plans)
})

test('a widened debug landing joins its side walls to the corridor shoulders', () => {
    const [, definition] = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const [, floor] = generateDungeonFloors(definition)
    const map = generateDebugDungeonMap(floor, 'loot-0', REGION_NAME)
    const collision = layer(map, 'Collision').data
    const stone = layer(map, 'Stone floor').data
    const surfaces = layer(map, 'Footstep surfaces').data
    for (const [x, rail] of [
        [4, masonry.east],
        [8, masonry.west],
    ]) {
        const approach = cellAt(map, x * 16, 12 * 16)
        assert.equal(collision[approach], 0)
        assert.ok(stone[approach] && surfaces[approach])
        assertWallFaces(map, approach + map.width, masonry.horizontal | rail)
    }
    assertWallFaces(map, 12 * map.width + 9, masonry.west)
    const furnishings = layer(map, 'Exit arch and wall torches').data
    const formerTorch = cellAt(map, 7 * 16, 13 * 16)
    assert.equal(collision[formerTorch], 0)
    assert.equal(furnishings[formerTorch], 0)
    assert.equal(furnishings[formerTorch + 1], 0)
    assert.equal(furnishings[formerTorch + 2], 3073)
})

test('a surface exit continues the corridor rail beside its recessed row', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const [floor] = generateDungeonFloors({
        ...definition,
        size: 'small',
        floorCount: 3,
    })
    const map = generateDebugDungeonMap(floor, 'masonry-layout-3', REGION_NAME)
    const walls = layer(map, 'Dungeon walls').data
    const collision = layer(map, 'Collision').data
    const furnishings = layer(map, 'Exit arch and wall torches').data
    const [exit] = layer(map, 'Dungeon passages').objects
    const left = cellAt(map, exit.x - 8, exit.y - 16)
    const right = left + 1
    assert.deepEqual(furnishings.slice(left, right + 1), [3157, 3158])
    assert.deepEqual(collision.slice(left - 1, right + 2), [1, 0, 0, 0])
    assert.equal(walls[left], 0)
    assert.equal(wallFaces(walls[right]), masonry.east)
    assert.ok(hasWallFaces(walls[right - map.width], masonry.east))
    for (const cell of [left, right]) {
        assert.equal(wallFaces(walls[cell + map.width]), masonry.horizontal)
    }
})

test('ordinary corridor corners join the masonry in both directions', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const [floor] = generateDungeonFloors(definition)
    const build = (corridorHeight) =>
        generateDungeonMap(
            { ...floor, floorCount: 1 },
            'ratata-debug',
            REGION_NAME,
            {
                width: 24,
                height: 22,
                rooms: [
                    {
                        x: 4,
                        y: 7,
                        width: 14,
                        height: 6,
                        centerX: 11,
                        centerY: 10,
                    },
                ],
                corridors: [{ x: 7, y: 13, width: 1, height: corridorHeight }],
            }
        )
    const corridor = build(3)
    const alcove = build(1)
    for (const [map, x, y, outside, continues] of [
        [corridor, 6, 13, -1, true],
        [corridor, 8, 13, 1, true],
        [alcove, 6, 13, -1, false],
        [alcove, 8, 13, 1, false],
    ]) {
        const walls = layer(map, 'Dungeon walls').data
        const collision = layer(map, 'Collision').data
        const cornerCell = y * map.width + x
        const adjoiningCells = [
            cornerCell + outside,
            cornerCell,
            cornerCell - outside,
            cornerCell + map.width,
        ]
        const rail = outside < 0 ? masonry.east : masonry.west
        assertWallFaces(map, adjoiningCells[0], masonry.horizontal)
        assertWallFaces(map, cornerCell, masonry.horizontal | rail)
        assert.equal(walls[adjoiningCells[2]], 0)
        if (continues) assertWallFaces(map, adjoiningCells[3], rail)
        assert.deepEqual(
            adjoiningCells.map((cell) => collision[cell]),
            [1, 1, 0, 1]
        )
        assert.equal(collision[cornerCell - map.width], 0)
        assert.equal(
            layer(map, 'Exit arch and wall torches').data[cornerCell],
            0
        )
    }
})

test('shallow alcoves join both side rails to the horizontal masonry', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    const [floor] = generateDungeonFloors({ ...definition, floorCount: 1 })
    const map = generateDungeonMap(floor, 'masonry-alcoves', REGION_NAME, {
        width: 32,
        height: 24,
        rooms: [
            { x: 5, y: 5, width: 6, height: 6, centerX: 8, centerY: 8 },
            { x: 5, y: 14, width: 22, height: 3, centerX: 16, centerY: 15 },
        ],
        corridors: [
            { x: 7, y: 11, width: 3, height: 3 },
            { x: 12, y: 13, width: 4, height: 1 },
            { x: 12, y: 17, width: 4, height: 1 },
        ],
    })
    const walls = layer(map, 'Dungeon walls').data
    const collision = layer(map, 'Collision').data

    for (const [x, inside, rail, northReturn, southReturn] of [
        [11, 1, masonry.east, masonry.southEast, masonry.northEast],
        [16, -1, masonry.west, masonry.southWest, masonry.northWest],
    ]) {
        const upper = 13 * map.width + x
        const lower = 17 * map.width + x
        const shoulder = DUNGEON_MASONRY_FIRST_GID + masonry.horizontal + rail

        assertWallFaces(map, upper, masonry.horizontal | rail)
        assertWallFaces(map, upper - map.width, northReturn)
        assertWallFaces(map, upper - inside, masonry.horizontal)
        assert.equal(collision[upper + inside], 0)
        assert.equal(collision[upper - map.width + inside], 1)
        assert.equal(walls[upper], shoulder + DUNGEON_MASONRY_RAIL_TO_CAP)

        assertWallFaces(map, lower, masonry.horizontal | rail)
        assertWallFaces(map, lower + map.width, southReturn)
        assertWallFaces(map, lower - inside, masonry.horizontal)
        assert.equal(collision[lower + inside], 0)
        assert.equal(collision[lower + map.width + inside], 1)
        assert.equal(walls[lower], shoulder)
    }
})

function roomContains(room, x, y) {
    return (
        x >= room.x &&
        x < room.x + room.width &&
        y >= room.y &&
        y < room.y + room.height
    )
}

function hasCollapseCorridorBypass(map, rooms, { x, y }) {
    const stone = layer(map, 'Stone floor').data
    const collision = layer(map, 'Collision').data
    const corridor = (px, py) => {
        if (px < 0 || py < 0 || px >= map.width * 16 || py >= map.height * 16)
            return false
        const index = cellAt(map, px, py)
        return (
            collision[index] === 0 &&
            stone[index] > 0 &&
            rooms.every((room) => !roomContains(room, px, py))
        )
    }
    const offsets = [-32, -16, 0, 16, 32]
    const inner = offsets.slice(1, -1)
    return (
        (offsets.every((dx) => corridor(x + dx, y)) &&
            [-16, 16].some((dy) =>
                inner.every((dx) => corridor(x + dx, y + dy))
            )) ||
        (offsets.every((dy) => corridor(x, y + dy)) &&
            [-16, 16].some((dx) =>
                inner.every((dy) => corridor(x + dx, y + dy))
            ))
    )
}

test('collapses use rooms and bypassable corridors, land in rooms and preserve routes', () => {
    const weights = new Set()
    let checksArchitecture = false
    let multipleOnOneFloor = false
    let differentMapSizes = false
    let corridorAndRoomOnSameFloor = false
    for (let index = 0; index < 12; index++) {
        const seed = `collapse-sweep-${index}`
        const floors = generateDungeonRegion(seed, WORLD_LOCATION_DEFINITIONS)
            .flatMap((dungeon) => generateDungeonFloors(dungeon, { seed }))
            .map((floor) => ({
                id: floor.id,
                map: generateDungeonMap(floor, seed, REGION_NAME),
            }))
        const byId = new Map(floors.map(({ id, map }) => [id, map]))
        const traps = generateDungeonCollapses(floors, seed)
        assert.deepEqual(traps, generateDungeonCollapses(floors, seed))
        assert.equal(new Set(traps.map(({ id }) => id)).size, traps.length)
        const opened = new Map()
        for (const { id, map } of floors) {
            const holes = traps.filter(({ locationId }) => locationId === id)
            const rooms = layer(map, 'Dungeon rooms').objects
            const corridorHoles = holes.filter(({ position: { x, y } }) =>
                rooms.every((room) => !roomContains(room, x, y))
            )
            corridorAndRoomOnSameFloor ||=
                corridorHoles.length === 1 && holes.length > 1
            assert.ok(corridorHoles.length <= 1)
            multipleOnOneFloor ||= holes.length > 1
            assert.ok(
                holes.length <=
                    readDungeonFloorPointPlan(map, seed).targetCollapses
            )
        }
        for (const trap of traps) {
            assert.equal(trap.id, `${trap.locationId}:collapse:${trap.cell}`)
            weights.add(trap.minimumWeightKg)
            assert.ok(trap.minimumWeightKg >= 55 && trap.minimumWeightKg <= 75)
            assert.equal(trap.holeGid, 2342)
            const upper = byId.get(trap.locationId)
            const lower = byId.get(trap.destinationLocationId)
            differentMapSizes ||= upper.width !== lower.width
            const down = layer(upper, 'Dungeon passages').objects.find(
                (passage) => property(passage, 'direction') === 'down'
            )
            const [up] = layer(lower, 'Dungeon passages').objects
            assert.deepEqual(trap.destination, {
                x:
                    trap.position.x +
                    (Math.floor(up.x / 16) - Math.floor(down.x / 16)) * 16,
                y:
                    trap.position.y +
                    (Math.floor(up.y / 16) - Math.floor(down.y / 16)) * 16,
            })
            assert.equal(
                property(down, 'destinationPassageId'),
                property(up, 'id')
            )
            for (const [map, point] of [
                [upper, trap.position],
                [lower, trap.destination],
            ]) {
                const index = cellAt(map, point.x, point.y)
                const collision = layer(map, 'Collision').data
                const stone = layer(map, 'Stone floor').data
                const rooms = layer(map, 'Dungeon rooms').objects
                assert.equal(collision[index], 0)
                assert.notEqual(stone[index], dungeonHoleGid)
                const doors = doorObjects(map)
                const columns = layer(map, 'Depth props')?.objects ?? []
                const secrets = layer(map, 'Dungeon secrets')?.objects ?? []
                checksArchitecture ||= doors.length + columns.length > 0
                assert.ok(
                    doors.every(
                        ({ x, y, width, height }) =>
                            point.x < x ||
                            point.x >= x + width ||
                            point.y < y - 16 ||
                            point.y >= y + height + 16
                    )
                )
                assert.ok(
                    columns.every(
                        ({ x, y, width, height }) =>
                            point.x + 8 <= x ||
                            point.x - 8 >= x + width ||
                            point.y + 8 <= y ||
                            point.y - 8 >= y + height
                    )
                )
                assert.ok(
                    secrets.every(
                        (secret) =>
                            index !==
                                cellAt(map, secret.x, secret.y) + map.width &&
                            JSON.parse(property(secret, 'tiles')).every(
                                (patch) => patch.index !== index
                            )
                    )
                )
                if (
                    map === upper &&
                    rooms.every((room) => !roomContains(room, point.x, point.y))
                ) {
                    assert.ok(hasCollapseCorridorBypass(map, rooms, point))
                    continue
                }
                const sides = [-16, 16]
                const hasRoomSquare = sides.some((dx) =>
                    sides.some((dy) =>
                        rooms.some((room) =>
                            [
                                [0, 0],
                                [dx, 0],
                                [0, dy],
                                [dx, dy],
                            ].every(([ox, oy]) => {
                                const x = point.x + ox
                                const y = point.y + oy
                                const cell = cellAt(map, x, y)
                                return (
                                    roomContains(room, x, y) &&
                                    collision[cell] === 0 &&
                                    stone[cell] > 0
                                )
                            })
                        )
                    )
                )
                assert.ok(hasRoomSquare)
            }
            assert.ok(
                !traps.some(
                    (other) =>
                        other.locationId === trap.destinationLocationId &&
                        other.position.x === trap.destination.x &&
                        other.position.y === trap.destination.y
                )
            )
            const collision = layer(upper, 'Collision').data
            const walkable = collision.filter((tile) => tile === 0).length
            const previous = opened.get(trap.locationId) ?? new Set()
            const start = cellAt(
                upper,
                property(down, 'arrivalX'),
                property(down, 'arrivalY')
            )
            const closed = new Set(
                doorObjects(upper).flatMap((door) => {
                    const first = cellAt(upper, door.x, door.y)
                    return [first, first + 1]
                })
            )
            for (const cell of previous) closed.add(cell)
            const before = connectedFloor(upper, trap.cell, closed)
            const neighbor = [
                trap.cell - 1,
                trap.cell + 1,
                trap.cell - upper.width,
                trap.cell + upper.width,
            ].find((cell) => before.has(cell))
            assert.notEqual(neighbor, undefined)
            previous.add(trap.cell)
            opened.set(trap.locationId, previous)
            closed.add(trap.cell)
            assert.equal(
                connectedFloor(upper, start, previous).size,
                walkable - previous.size
            )
            assert.equal(
                connectedFloor(upper, neighbor, closed).size,
                before.size - 1
            )
        }
    }
    assert.ok(weights.size > 1)
    assert.ok(checksArchitecture)
    assert.ok(multipleOnOneFloor)
    assert.ok(differentMapSizes)
    assert.ok(corridorAndRoomOnSameFloor)
})

test('compact stairs connect independent reciprocal pairs and preserve routes around both', () => {
    let alternatives = 0
    let togetherWithCollapse = 0
    for (const seed of [
        'wall-stairs-100',
        ...Array.from({ length: 10 }, (_, index) => `collapse-sweep-${index}`),
    ]) {
        const floors = generateDungeonRegion(seed, WORLD_LOCATION_DEFINITIONS)
            .flatMap((dungeon) => generateDungeonFloors(dungeon, { seed }))
            .map((floor) => ({
                id: floor.id,
                map: generateDungeonMap(floor, seed, REGION_NAME),
            }))
        const collapses = generateDungeonCollapses(floors, seed)
        const original = structuredClone(floors)
        const repeat = structuredClone(floors)
        addAlternateDungeonStairs(floors, seed, collapses)
        addAlternateDungeonStairs(repeat, seed, collapses)
        assert.deepEqual(floors, repeat)
        addAlternateDungeonStairs(repeat, seed, collapses)
        assert.deepEqual(floors, repeat)
        for (const [index, { id, map }] of floors.entries()) {
            const passages = layer(map, 'Dungeon passages').objects
            const regular = passages.filter(
                (passage) => !property(passage, 'alternate')
            )
            const compact = passages.filter((passage) =>
                property(passage, 'alternate')
            )
            const before = original[index].map
            assert.deepEqual(regular, layer(before, 'Dungeon passages').objects)
            const collision = layer(map, 'Collision').data
            const stone = layer(map, 'Stone floor').data
            const surfaces = layer(map, 'Footstep surfaces').data
            if (compact.length === 0) {
                assert.deepEqual(map, before)
                continue
            }
            const compactCells = compact.map(({ x, y }) => cellAt(map, x, y))
            const ascent = compact.find(
                (stair) => property(stair, 'direction') === 'up'
            )
            const ascentCell = ascent && cellAt(map, ascent.x, ascent.y)
            for (const name of [
                'Collision',
                'Footstep surfaces',
                'Dungeon walls',
                'Exit arch and wall torches',
            ]) {
                const after = layer(map, name).data
                assert.ok(
                    layer(before, name).data.every(
                        (gid, index) =>
                            index === ascentCell || after[index] === gid
                    )
                )
            }
            assert.equal(map.nextobjectid, before.nextobjectid + compact.length)
            assert.equal(
                new Set(
                    compact.map((passage) => property(passage, 'direction'))
                ).size,
                compact.length
            )
            assert.ok(
                layer(before, 'Stone floor').data.every(
                    (gid, index) =>
                        compactCells.includes(index) || stone[index] === gid
                )
            )
            const closed = new Set(
                doorObjects(map).flatMap((door) => {
                    const first = cellAt(map, door.x, door.y)
                    return [first, first + 1]
                })
            )
            const holes = collapses.filter(
                ({ locationId }) => locationId === id
            )
            for (const [stairIndex, stair] of compact.entries()) {
                alternatives++
                if (holes.length > 0) togetherWithCollapse++
                const cell = compactCells[stairIndex]
                const direction = property(stair, 'direction')
                const primary = regular.find(
                    (passage) => property(passage, 'direction') === direction
                )
                const targetId = property(stair, 'destinationLocationId')
                const target = floors.find(({ id }) => id === targetId).map
                const counterpart = layer(
                    target,
                    'Dungeon passages'
                ).objects.find(
                    (passage) =>
                        property(passage, 'id') ===
                        property(stair, 'destinationPassageId')
                )
                assert.equal(stair.type, 'dungeon_passage')
                assert.equal(stair.id, before.nextobjectid + stairIndex)
                assert.equal(
                    property(stair, 'id'),
                    `${id}:alternate-${direction}`
                )
                assert.equal(
                    targetId,
                    property(primary, 'destinationLocationId')
                )
                assert.equal(property(counterpart, 'alternate'), true)
                assert.notEqual(property(counterpart, 'direction'), direction)
                assert.equal(property(counterpart, 'destinationLocationId'), id)
                assert.equal(
                    property(counterpart, 'destinationPassageId'),
                    property(stair, 'id')
                )
                assert.notEqual(
                    property(stair, 'destinationPassageId'),
                    property(primary, 'destinationPassageId')
                )
                const { x, y } = stair
                assert.deepEqual([x % 16, y % 16], [8, 8])
                assert.deepEqual(
                    [
                        'triggerX',
                        'triggerY',
                        'triggerWidth',
                        'triggerHeight',
                    ].map((name) => property(stair, name)),
                    [x - 8, y - 8, 16, 16]
                )
                assert.deepEqual(
                    ['arrivalX', 'arrivalY'].map((name) =>
                        property(stair, name)
                    ),
                    [x, y + 16]
                )
                assert.equal(collision[cell], 0)
                assert.equal(collision[cell + map.width], 0)
                assert.ok(surfaces[cell])
                if (direction === 'up') {
                    assert.equal(layer(before, 'Collision').data[cell], 1)
                    assertWallFaces(before, cell, masonry.horizontal)
                    assert.equal(
                        layer(map, 'Dungeon walls').data[cell],
                        layer(before, 'Dungeon walls').data[cell]
                    )
                    assert.equal(
                        layer(map, 'Exit arch and wall torches').data[cell],
                        alternateAscentGid
                    )
                    assert.equal(stone[cell], 0)
                    for (const wall of [cell - 1, cell + 1, cell - map.width]) {
                        assert.equal(collision[wall], 1)
                    }
                } else assert.equal(stone[cell], alternateStairGid)
                for (const other of passages.filter(
                    (passage) => passage !== stair
                )) {
                    assert.ok(Math.hypot(x - other.x, y - other.y) >= 48)
                    assert.ok(
                        Math.hypot(
                            x - property(other, 'arrivalX'),
                            y - property(other, 'arrivalY')
                        ) >= 32
                    )
                }
                for (const fall of collapses) {
                    const hazard =
                        fall.locationId === id
                            ? fall.cell
                            : fall.destinationLocationId === id
                              ? cellAt(
                                    map,
                                    fall.destination.x,
                                    fall.destination.y
                                )
                              : undefined
                    assert.ok(hazard !== cell && hazard !== cell + map.width)
                }
                for (const doorCells of [new Set(), closed]) {
                    const component = connectedFloor(map, cell, doorCells)
                    const avoided = new Set([
                        ...doorCells,
                        ...compactCells,
                        ...holes.map(({ cell }) => cell),
                    ])
                    assert.equal(
                        connectedFloor(map, cell + map.width, avoided).size,
                        [...component].filter((tile) => !avoided.has(tile))
                            .length
                    )
                }
            }
        }
    }
    assert.ok(alternatives > 1)
    assert.ok(togetherWithCollapse > 1)
})

test('one seeded shortcut per cave pairs distinct landings two floors apart', () => {
    const definition = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    for (const seed of [
        'ratata-debug',
        'shortcut-1',
        'shortcut-2',
        'shortcut-3',
    ]) {
        const floors = generateDungeonFloors(definition).map((floor) => ({
            id: floor.id,
            map: generateDungeonMap(floor, seed, REGION_NAME),
        }))
        const collapses = generateDungeonCollapses(floors, seed)
        const passages = ({ map }) => layer(map, 'Dungeon passages').objects
        addAlternateDungeonStairs(floors, seed, collapses)
        const original = structuredClone(floors)
        const repeat = structuredClone(floors)
        addDungeonShortcutStairs(floors, seed, collapses)
        addDungeonShortcutStairs(repeat, seed, collapses)
        addDungeonShortcutStairs(repeat, seed, collapses)
        assert.deepEqual(floors, repeat)
        const shortcuts = floors.flatMap((floor, index) =>
            passages(floor)
                .filter((passage) => property(passage, 'skipsFloor') === true)
                .map((passage) => ({ floor, index, passage }))
        )
        assert.equal(shortcuts.length, 2)
        const [upper, lower] = shortcuts
        assert.equal(lower.index, upper.index + 2)
        for (const [source, target, direction] of [
            [upper, lower, 'down'],
            [lower, upper, 'up'],
        ]) {
            const { floor, index, passage } = source
            const { id, map } = floor
            assert.equal(property(passage, 'direction'), direction)
            assert.equal(property(passage, 'alternate'), true)
            assert.equal(property(passage, 'id'), `${id}:shortcut-${direction}`)
            assert.equal(
                property(passage, 'destinationLocationId'),
                target.floor.id
            )
            assert.equal(
                property(passage, 'destinationPassageId'),
                property(target.passage, 'id')
            )
            const existing = passages(original[index])
            assert.deepEqual(
                passages(floor).filter((entry) => entry !== passage),
                existing
            )
            const { x, y } = passage
            const cell = cellAt(map, x, y)
            const arrival = cellAt(
                map,
                property(passage, 'arrivalX'),
                property(passage, 'arrivalY')
            )
            for (const other of existing) {
                assert.ok(Math.hypot(x - other.x, y - other.y) >= 48)
                assert.ok(
                    Math.hypot(
                        x - property(other, 'arrivalX'),
                        y - property(other, 'arrivalY')
                    ) >= 48
                )
            }
            const blocked = new Set(
                passages(floor)
                    .filter((entry) => property(entry, 'alternate'))
                    .map((entry) => cellAt(map, entry.x, entry.y))
            )
            for (const trap of collapses) {
                if (trap.locationId === id) blocked.add(trap.cell)
                if (trap.destinationLocationId === id) {
                    const landing = cellAt(
                        map,
                        trap.destination.x,
                        trap.destination.y
                    )
                    assert.notEqual(cell, landing)
                    assert.notEqual(arrival, landing)
                }
            }
            assert.equal(arrival, cell + map.width)
            assert.ok(!blocked.has(arrival))
            const safe = connectedFloor(map, arrival, blocked)
            const collision = layer(map, 'Collision').data
            assert.equal(
                safe.size,
                collision.filter(
                    (value, tile) => value === 0 && !blocked.has(tile)
                ).length
            )
            assert.equal(
                map.tilesets.filter(
                    ({ firstgid }) => firstgid === alternateAscentGid
                ).length,
                1
            )
        }
        if (seed === 'ratata-debug')
            assert.equal(
                passages(upper.floor).filter(
                    (passage) => property(passage, 'direction') === 'down'
                ).length,
                3
            )
    }
})

test('omits both compact stairs when the lower floor has no free wall recess', () => {
    const seed = 'wall-stairs-100'
    const [definition] = generateDungeonRegion(seed, WORLD_LOCATION_DEFINITIONS)
    const floors = generateDungeonFloors(definition).map((floor) => ({
        id: floor.id,
        map: generateDungeonMap(floor, seed, REGION_NAME),
    }))
    const intact = structuredClone(floors)
    addAlternateDungeonStairs(intact, seed, [])
    assert.ok(
        layer(intact[0].map, 'Dungeon passages').objects.some(
            (passage) =>
                property(passage, 'id') === `${floors[0].id}:alternate-down`
        )
    )
    const [upper, lower] = floors
    const furnishings = layer(lower.map, 'Exit arch and wall torches').data
    for (const [index, gid] of layer(
        lower.map,
        'Dungeon walls'
    ).data.entries()) {
        if (hasWallFaces(gid, masonry.horizontal)) furnishings[index] ||= 3072
    }
    const originalUpper = structuredClone(upper)
    addAlternateDungeonStairs(floors, seed, [])
    assert.deepEqual(upper, originalUpper)
    assert.ok(
        layer(lower.map, 'Dungeon passages').objects.every(
            (passage) => property(passage, 'id') !== `${lower.id}:alternate-up`
        )
    )
})

test('debug cave signs mark fixed traps with the correct weights and signed landings', () => {
    const floors = debugDungeonDefinitions(CENTER_LOCATION_ID)
        .filter(({ id }) => id !== DEBUG_PROCEDURAL_CAVE_ID)
        .flatMap(generateDungeonFloors)
        .map((floor) => ({
            id: floor.id,
            map: generateDebugDungeonMap(floor, 'loot-0', REGION_NAME),
        }))
    const { collapses: traps } = generateDungeonFloorFeatures(
        floors,
        'loot-0',
        true
    )
    assert.equal(dungeonCrackedFloorGid, 2178)
    assert.deepEqual(
        traps.map(({ locationId, position, destination, minimumWeightKg }) => [
            locationId,
            position.x,
            position.y,
            destination.x,
            destination.y,
            minimumWeightKg,
        ]),
        [
            ['dungeon-debug-deep', 136, 296, 136, 168, 60],
            ['dungeon-debug-deepest', 136, 296, 136, 168, 70],
            ['dungeon-debug-deepest-floor-2', 136, 264, 248, 264, 60],
        ]
    )
    const upper = floors.find(({ id }) => id === 'dungeon-debug-deep')
    const lower = floors.find(({ id }) => id === 'dungeon-debug-deep-floor-2')
    for (const [source, target, direction, opposite, x, y, imageLayer, gid] of [
        [
            upper,
            lower,
            'down',
            'up',
            280,
            296,
            'Stone floor',
            alternateStairGid,
        ],
        [
            lower,
            upper,
            'up',
            'down',
            88,
            104,
            'Exit arch and wall torches',
            alternateAscentGid,
        ],
    ]) {
        const compact = layer(source.map, 'Dungeon passages').objects.find(
            (passage) =>
                property(passage, 'id') ===
                `${source.id}:alternate-${direction}`
        )
        assert.deepEqual([compact.x, compact.y], [x, y])
        assert.equal(
            property(compact, 'destinationPassageId'),
            `${target.id}:alternate-${opposite}`
        )
        assert.equal(
            layer(source.map, imageLayer).data[cellAt(source.map, x, y)],
            gid
        )
    }
    for (const trap of traps) {
        const { map } = floors.find(({ id }) => id === trap.locationId)
        assert.equal(
            layer(map, 'Stone floor').data[trap.cell],
            dungeonCrackedFloorGid
        )
        const sign = interactions(map).find(
            (object) =>
                property(object, 'interactionId') ===
                `${trap.locationId}:collapse-sign`
        )
        assert.equal(sign.x + 24, trap.position.x)
        assert.equal(sign.y + 8, trap.position.y)
        assert.equal(
            property(sign, 'textMessageKey'),
            `authored.map.debugCollapse${trap.minimumWeightKg}.text`
        )
        assert.match(
            property(sign, 'text'),
            new RegExp(
                `восточная.*${trap.minimumWeightKg} кг.*без оружия.*по воздуху`,
                'iu'
            )
        )
    }
})

test('secret walls share the closed wall art and open one connected cluster with a single guarded reward', () => {
    const counts = new Set()
    let floorCount = 0
    let clusterCount = 0
    let nestedCount = 0
    for (const seed of [
        'dungeon-832',
        ...Array.from({ length: 48 }, (_, i) => `secret-sweep-${i}`),
    ]) {
        const floors = generateDungeonRegion(
            seed,
            WORLD_LOCATION_DEFINITIONS
        ).flatMap((dungeon) => generateDungeonFloors(dungeon, { seed }))
        for (const floor of floors) {
            floorCount++
            const map = generateDungeonMap(floor, seed, REGION_NAME)
            const secrets = layer(map, 'Dungeon secrets')?.objects ?? []
            if (seed === 'dungeon-832' && floor.id === 'dungeon-small') {
                assert.equal(floor.surfaceLocationId, CENTER_LOCATION_ID)
                assert.equal(floor.floorCount, 3)
                assert.equal(secrets.length, 2)
            }
            if (!secrets.length) continue
            clusterCount++
            if (secrets.length === 2) nestedCount++
            counts.add(checkSecrets(map, secrets))
        }
    }
    assert.deepEqual([...counts].sort(), [1, 2, 3])
    assert.ok(
        clusterCount / floorCount > 0.2 && clusterCount / floorCount < 0.4
    )
    assert.ok(nestedCount > 0 && nestedCount < clusterCount)
})

test('opening the secret recomposes the mouth and reveals columns beside the chest', () => {
    const [cave] = debugDungeonDefinitions(CENTER_LOCATION_ID)
    const [floor] = generateDungeonFloors(cave)
    const map = generateDebugDungeonMap(floor, 'secret-mouth', REGION_NAME)
    const [secret] = layer(map, 'Dungeon secrets').objects
    const walls = layer(map, 'Dungeon walls').data
    const mouth = cellAt(map, secret.x, secret.y)
    const { horizontal, east, west } = masonry
    for (const cell of [mouth - 1, mouth, mouth + 1])
        assertWallFaces(map, cell, horizontal)

    checkSecrets(map, [secret])
    assert.equal(walls[mouth], 0)
    assertWallFaces(map, mouth - 1, horizontal | east)
    assertWallFaces(map, mouth + 1, horizontal | west)
    for (const cell of [mouth - 1, mouth + 1])
        assert.ok(
            walls[cell] >
                DUNGEON_MASONRY_FIRST_GID + DUNGEON_MASONRY_RAIL_TO_CAP
        )
    assertWallFaces(map, mouth - map.width - 1, east)
    assertWallFaces(map, mouth - map.width + 1, west)
    const chamberShoulder = mouth - 3 * map.width
    assertWallFaces(map, chamberShoulder - 1, horizontal | east)
    assertWallFaces(map, chamberShoulder + 1, horizontal | west)
    const stone = layer(map, 'Stone floor').data
    const solid = layer(map, 'Collision').data
    const surfaces = layer(map, 'Footstep surfaces').data
    for (const x of [15, 19]) {
        const cell = 6 * map.width + x
        assert.equal(walls[cell], columnGid)
        assert.equal(stone[cell], 2177)
        assert.equal(solid[cell], 1)
        assert.equal(surfaces[cell], 0)
        for (const side of [-1, 1, -map.width, map.width])
            assert.equal(solid[cell + side], 0)
    }
})

function checkSecrets(map, secrets) {
    assert.ok(secrets.length === 1 || secrets.length === 2)
    const [passage] = layer(map, 'Dungeon passages').objects
    const startX = property(passage, 'arrivalX')
    const startY = property(passage, 'arrivalY')
    const start = cellAt(map, startX, startY)
    const solid = layer(map, 'Collision').data
    const floor = layer(map, 'Stone floor').data
    const walls = layer(map, 'Dungeon walls').data
    const surfaces = layer(map, 'Footstep surfaces').data
    const ordinary = connectedFloor(map, start)
    const architectureCells = new Set([
        ...doorObjects(map).flatMap((door) => {
            const first = cellAt(map, door.x, door.y)
            return [first, first + 1]
        }),
        ...(layer(map, 'Depth props')?.objects ?? []).map((column) =>
            cellAt(map, column.x + 8, property(column, 'baseY'))
        ),
    ])
    const chest = JSON.parse(property(secrets.at(-1), 'chest'))
    const guards = JSON.parse(property(secrets.at(-1), 'guards'))
    const rewardCells = [chest, ...guards].map(({ x, y }) => cellAt(map, x, y))
    assert.equal(guards.length, 2)
    assert.equal(new Set(rewardCells).size, 3)
    assert.deepEqual(chest.items.map(({ itemId }) => itemId).slice(0, 2), [
        'food',
        'torch',
    ])
    assert.ok(rewardCells.every((cell) => !ordinary.has(cell)))
    let rooms = 0
    for (const [index, secret] of secrets.entries()) {
        const door = cellAt(map, secret.x, secret.y)
        assert.equal(solid[door], 1)
        assert.equal(floor[door], 0)
        assertWallFaces(map, door, masonry.horizontal)
        const before = connectedFloor(map, start)
        assert.ok(before.has(door + map.width))
        assert.ok(rewardCells.every((cell) => !before.has(cell)))
        if (index === 0) assert.equal(property(secret, 'requires'), undefined)
        else
            assert.equal(
                JSON.parse(property(secret, 'requires')),
                property(secrets[0], 'id')
            )
        if (index < secrets.length - 1) {
            assert.equal(property(secret, 'chest'), undefined)
            assert.equal(property(secret, 'guards'), undefined)
        }
        const patch = JSON.parse(property(secret, 'tiles'))
        assert.equal(
            new Set(patch.map(({ index }) => index)).size,
            patch.length
        )
        const opened = patch.filter((cell) => !cell.solid && solid[cell.index])
        for (const cell of patch) {
            assert.ok(!architectureCells.has(cell.index))
            solid[cell.index] = cell.solid ? 1 : 0
            floor[cell.index] = cell.floorGid
            walls[cell.index] = cell.wallGid
            surfaces[cell.index] = cell.surfaceGid
        }
        for (const { index: cell } of opened) {
            assert.equal(walls[cell], 0)
            for (const [neighbor, face] of [
                [cell - 1, masonry.east],
                [cell + 1, masonry.west],
                [cell - map.width, masonry.horizontal],
                [cell + map.width, masonry.horizontal],
            ]) {
                if (solid[neighbor] && walls[neighbor] !== columnGid)
                    assertWallFaces(map, neighbor, face)
            }
        }
        const after = connectedFloor(map, start)
        assert.ok(after.size > before.size)
        assert.equal(after.size, solid.filter((tile) => tile === 0).length)
        assert.equal(solid[door], 0)
        assert.ok(floor[door] && surfaces[door] === 2177)
        for (const cell of after) {
            if (before.has(cell) || cell === door) continue
            for (const neighbor of [
                cell - 1,
                cell + 1,
                cell - map.width,
                cell + map.width,
            ]) {
                assert.ok(
                    !before.has(neighbor),
                    'only the revealed doorway connects the two areas'
                )
            }
        }
        rooms += property(secret, 'roomCount')
    }
    const complete = connectedFloor(map, start)
    assert.ok(rewardCells.every((cell) => complete.has(cell)))
    return rooms
}

test('tower thresholds and arrival cells reach the ordinary surface roads', () => {
    for (const [index, definition] of WORLD_LOCATION_DEFINITIONS.entries()) {
        const dungeon = {
            ...generateDungeonRegion(
                'tower-sweep',
                WORLD_LOCATION_DEFINITIONS
            )[0],
            surfaceLocationId: definition.id,
            towerVariant: index % 3,
        }
        const maps =
            definition.id === CENTER_LOCATION_ID
                ? ['grid', 'organic', 'ring'].map((style) =>
                      generateCity('dungeon-9', style, dungeon)
                  )
                : [generateWorldMap(definition, { dungeonEntrance: dungeon })]
        for (const map of maps) {
            const [passage] = layer(map, 'Dungeon passages').objects
            checkTowerGround(map, passage)
            assert.equal(property(passage, 'destinationLocationId'), dungeon.id)
            assert.equal(property(passage, 'direction'), 'down')
            assert.equal(
                property(passage, 'destinationPassageId'),
                `${dungeon.id}:exit`
            )
            assert.ok(
                !passage.properties.some(({ name }) => name === 'triggerRadius')
            )
            assert.deepEqual(
                ['triggerX', 'triggerY', 'triggerWidth', 'triggerHeight'].map(
                    (name) => property(passage, name)
                ),
                [passage.x - 8, passage.y - 8, 16, 16]
            )
            const reachable = connectedFloor(map, cellAt(map, 48 * 16, 3 * 16))
            assert.ok(
                reachable.has(cellAt(map, passage.x, passage.y)),
                definition.id
            )
            assert.ok(
                reachable.has(
                    cellAt(
                        map,
                        property(passage, 'arrivalX'),
                        property(passage, 'arrivalY')
                    )
                ),
                definition.id
            )
            const tower = layer(map, 'Depth props').objects.find(
                (object) => object.name === 'dungeon tower'
            )
            assert.ok(tower)
            const towerTileset = map.tilesets.find((entry) =>
                entry.source.endsWith('/dungeon-towers.json')
            )
            assert.equal(
                JSON.parse(property(tower, 'tiles'))[0],
                towerTileset.firstgid + dungeon.towerVariant * 3
            )
        }
    }
    const westernRuins = WORLD_LOCATION_DEFINITIONS.find(
        (definition) => definition.id === WESTERN_RUINS_LOCATION_ID
    )
    const first = generateWorldMap(westernRuins)
    assert.equal(layer(first, 'Dungeon passages'), undefined)
    assert.deepEqual(
        generateWorldMap(westernRuins, { dungeonEntrance: undefined }),
        first
    )
})

function checkTowerGround(map, passage) {
    const solid = layer(map, 'Collision').data
    const at = (dx, dy) => cellAt(map, passage.x + 16 * dx, passage.y + 16 * dy)
    assert.deepEqual(
        [-1, 0, 1].map((dx) => solid[at(dx, -2)]),
        [0, 0, 0]
    )
    assert.deepEqual(
        [-1, 0, 1].map((dx) => solid[at(dx, -1)]),
        [0, 1, 0]
    )
    assert.deepEqual(
        [-1, 0, 1].map((dx) => solid[at(dx, 0)]),
        [1, 0, 1]
    )
    assert.equal(solid[at(0, 1)], 0)
}
