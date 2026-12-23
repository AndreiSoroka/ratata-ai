import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import test from 'node:test'

import {
    cartApproachPoint,
    cartBounds,
    MARKET_CART_ANCHOR,
} from '../contracts/src/carts.ts'
import {
    ABANDONED_FARM_LOCATION_ID,
    ABANDONED_FARM_PLOTS,
    FARM_LOCATION_ID,
    FARM_PLOTS,
} from '../contracts/src/farms.ts'
import {
    CENTER_LOCATION_ID,
    QUEST_BOARD_OBJECT_ID,
    WORLD_DIRECTIONS,
    WORLD_LOCATION_DEFINITIONS,
    worldLocationNeighbor,
} from '../contracts/src/world.ts'
import { worldSignMessages } from '../contracts/src/worldSignText.ts'
import { readRoadCells } from '../apps/backend/src/game/navigationRoads.ts'
import { endKey, planRegion } from './regional-landscape.mjs'
import { roadStyle } from './regional-roads.mjs'
import { planFortifications } from './city-fortifications.mjs'
import { CITY_BUILDINGS } from './city-layout.mjs'
import { generateCity, generateWorldMap } from './generate-map.mjs'
import { soilGid, pavingGid } from './generate-ground.mjs'

const layer = (map, name) => map.layers.find((entry) => entry.name === name)
const value = (object, key) =>
    object.properties.find((entry) => entry.name === key)?.value
const readShipped = (id) =>
    JSON.parse(
        fs.readFileSync(
            new URL(
                `../apps/frontend/public/game/map/${id}.json`,
                import.meta.url
            ),
            'utf8'
        )
    )
const tileRect = (object) => ({
    x: object.x / 16,
    y: object.y / 16,
    w: object.width / 16,
    h: object.height / 16,
})
const intersect = (a, b, pad = 0) =>
    a.x - pad < b.x + b.w &&
    a.x + a.w + pad > b.x &&
    a.y - pad < b.y + b.h &&
    a.y + a.h + pad > b.y
const cells = ({ x, y, w, h }) =>
    Array.from({ length: w * h }, (_, index) => [
        x + (index % w),
        y + Math.floor(index / w),
    ])
function reached(map, start) {
    const solid = layer(map, 'Collision').data,
        result = new Set([start[1] * 96 + start[0]])
    for (const cell of result) {
        const x = cell % 96,
            y = Math.floor(cell / 96)
        for (const [nx, ny] of [
            [x - 1, y],
            [x + 1, y],
            [x, y - 1],
            [x, y + 1],
        ])
            if (
                nx >= 0 &&
                ny >= 0 &&
                nx < 96 &&
                ny < 80 &&
                !solid[ny * 96 + nx]
            )
                result.add(ny * 96 + nx)
    }
    return result
}
function verify(map, style, label) {
    assert.equal(map.width, 96, label)
    assert.equal(map.height, 80, label)
    assert.equal(value(map, 'cityStyle'), style, label)
    assert.ok(value(map, 'cityLayoutAttempts') <= 32, label)
    const buildings = layer(map, 'Buildings').objects
    const doors = layer(map, 'World interactions').objects.filter(
        (object) => object.type === 'door'
    )
    assert.equal(buildings.length, 11, label)
    assert.equal(doors.length, buildings.length, label)
    for (const [index, definition] of CITY_BUILDINGS.entries()) {
        const building = buildings.find((entry) => entry.id === 100 + index)
        assert.ok(building, label)
        assert.equal(building.width, definition.w * 16, label)
        assert.equal(building.height, definition.h * 16, label)
        assert.equal(
            value(building, 'semanticId'),
            `novogorod.${definition.key}`,
            label
        )
        const door = doors.find(
            (object) =>
                value(object, 'interactionId') ===
                `${CENTER_LOCATION_ID}:door:novogorod.${definition.key}`
        )
        assert.ok(door, label)
        assert.equal(door.x + 8, value(building, 'entryX'), label)
        assert.equal(door.y + 8, value(building, 'entryY'), label)
        assert.equal(
            value(door, 'doorState'),
            ['baker', 'weaver'].includes(definition.key) ? 'closed' : 'open',
            label
        )
        assert.equal(value(door, 'doorAppearance'), undefined, label)
        for (const other of buildings.filter(
            (entry) => entry.id !== building.id
        ))
            assert.equal(
                intersect(tileRect(building), tileRect(other), 2),
                false,
                `${label}: two-tile house clearance`
            )
    }
    const fort = layer(map, 'Fortifications').objects
    const corners = fort.filter((entry) => entry.type === 'corner_tower')
    const supports = fort.filter((entry) => entry.type === 'gate_support')
    const leaves = fort.filter((entry) => entry.type === 'gate_leaf')
    const gates = fort.filter((entry) => entry.type === 'gate')
    assert.equal(corners.length, 4, label)
    assert.equal(supports.length, 8, label)
    assert.equal(leaves.length, 8, label)
    assert.equal(gates.length, 4, label)
    assert.deepEqual(
        new Set(gates.map((entry) => value(entry, 'direction'))),
        new Set(['north', 'south', 'west', 'east']),
        label
    )
    const structures = layer(map, 'Ruins').data,
        solid = layer(map, 'Collision').data
    const bakery = buildings.find(
        (entry) => value(entry, 'semanticId') === 'novogorod.baker'
    )
    const ovens = layer(map, 'World interactions').objects.filter(
        (object) => object.type === 'oven'
    )
    assert.equal(ovens.length, 1, label)
    const oven = ovens[0]
    const ovenTiles = tileRect(oven)
    const bakeryTiles = tileRect(bakery)
    assert.equal(
        value(oven, 'interactionId'),
        `${CENTER_LOCATION_ID}:oven:bakery`,
        label
    )
    assert.ok(
        ovenTiles.x > bakeryTiles.x &&
            ovenTiles.x + ovenTiles.w < bakeryTiles.x + bakeryTiles.w,
        label
    )
    assert.ok(
        ovenTiles.y > bakeryTiles.y &&
            ovenTiles.y + ovenTiles.h < bakeryTiles.y + bakeryTiles.h,
        label
    )
    for (const [x, y] of cells(ovenTiles)) {
        assert.equal(solid[y * 96 + x], 1, `${label}: solid oven footprint`)
    }
    const bakeryDoor = doors.find(
        (object) =>
            value(object, 'interactionId') ===
            `${CENTER_LOCATION_ID}:door:novogorod.baker`
    )
    assert.ok(
        reached(map, [bakeryDoor.x / 16, bakeryDoor.y / 16]).has(
            (ovenTiles.y + ovenTiles.h) * 96 + ovenTiles.x
        ),
        `${label}: reachable oven approach`
    )
    const guild = buildings.find((entry) => value(entry, 'kind') === 'guild')
    const boards = layer(map, 'World interactions').objects.filter(
        (entry) => entry.type === 'quest_board'
    )
    assert.equal(boards.length, 1, label)
    const board = boards[0]
    const boardCell = (board.y / 16) * 96 + board.x / 16
    assert.equal(value(board, 'interactionId'), QUEST_BOARD_OBJECT_ID, label)
    assert.equal(board.x + 8, value(guild, 'entryX') - 32, label)
    assert.equal(board.y + 8, value(guild, 'entryY') + 16, label)
    assert.equal(solid[boardCell], 0, `${label}: walkable guild entrance`)
    const visual = Array(96 * 80).fill(0)
    for (const prop of layer(map, 'Depth props').objects) {
        const tiles = JSON.parse(value(prop, 'tiles')),
            columns = value(prop, 'columns')
        for (const [index, gid] of tiles.entries())
            visual[
                (prop.y / 16 + Math.floor(index / columns)) * 96 +
                    prop.x / 16 +
                    (index % columns)
            ] = gid
    }
    assert.equal(
        visual[boardCell],
        512 + 83,
        `${label}: visible guild quest board`
    )
    for (const corner of corners) {
        assert.equal(corner.width, 48, label)
        assert.equal(corner.height, 48, label)
        const { x, y } = tileRect(corner)
        for (let dy = 0; dy < 3; dy++)
            for (let dx = 0; dx < 3; dx++)
                assert.equal(
                    structures[(y + dy) * 96 + x + dx],
                    512 + [96, 108, 120][dy] + dx,
                    `${label}: complete square corner`
                )
    }
    for (const support of supports) {
        assert.equal(support.width, 32, label)
        assert.equal(support.height, 32, label)
        const { x, y } = tileRect(support)
        for (let dy = 0; dy < 2; dy++)
            for (let dx = 0; dx < 2; dx++)
                assert.equal(
                    structures[(y + dy) * 96 + x + dx],
                    512 + (dy ? 120 : 96) + (dx ? 2 : 0),
                    `${label}: complete compact support`
                )
    }
    for (const leaf of leaves) {
        assert.equal(leaf.width * leaf.height, 3 * 16 * 16, label)
        for (const [index, [x, y]] of cells(tileRect(leaf)).entries()) {
            const expected = JSON.parse(value(leaf, 'tiles'))[index]
            assert.ok(expected > 0 && expected <= 16, label)
            assert.equal(
                visual[y * 96 + x],
                expected,
                `${label}: visible opened gate leaf`
            )
            assert.equal(
                solid[y * 96 + x],
                1,
                `${label}: folded leaf stays along solid wall`
            )
        }
    }
    const actualParts = [...corners, ...supports, ...leaves]
    for (let x = 12; x <= 84; x++)
        for (const y of [12, 67])
            if (Math.abs(x - 48) > 3)
                actualParts.push({
                    x: x * 16,
                    y: y * 16,
                    width: 16,
                    height: 16,
                })
    for (let y = 12; y <= 67; y++)
        for (const x of [12, 84])
            if (Math.abs(y - 40) > 3)
                actualParts.push({
                    x: x * 16,
                    y: y * 16,
                    width: 16,
                    height: 16,
                })
    for (const building of buildings)
        for (const part of actualParts)
            assert.equal(
                intersect(tileRect(building), tileRect(part), 2),
                false,
                `${label}: fortifications/roof clearance`
            )
    for (const prop of layer(map, 'Depth props').objects) {
        const rectangle = tileRect(prop)
        if (leaves.some((leaf) => intersect(rectangle, tileRect(leaf))))
            continue
        if (
            prop.x === board.x &&
            prop.y === board.y &&
            prop.width === board.width &&
            prop.height === board.height
        ) {
            // The authored, walkable board is part of the guild entrance.
            assert.ok(
                !actualParts.some((part) =>
                    intersect(rectangle, tileRect(part))
                ),
                label
            )
            continue
        }
        for (const part of actualParts)
            assert.equal(
                intersect(rectangle, tileRect(part), 2),
                false,
                `${label}: no later prop in fortification buffer`
            )
        for (const building of buildings) {
            const house = tileRect(building)
            if (
                rectangle.x >= house.x &&
                rectangle.y >= house.y &&
                rectangle.x + rectangle.w <= house.x + house.w &&
                rectangle.y + rectangle.h <= house.y + house.h
            )
                continue
            assert.equal(
                intersect(rectangle, house, 2),
                false,
                `${label}: two free cells around house`
            )
        }
    }
    const junctions = [...corners, ...supports]
    for (const part of actualParts.filter(
        (entry) => entry.width === 16 && entry.height === 16
    )) {
        if (
            junctions.some((junction) =>
                intersect(tileRect(part), tileRect(junction))
            )
        )
            continue
        const x = part.x / 16,
            y = part.y / 16
        assert.equal(
            structures[y * 96 + x],
            512 + ([12, 67].includes(y) ? 100 : 123),
            `${label}: unchanged complete stone wall`
        )
    }

    const posts = layer(map, 'City anchors').objects.filter((anchor) =>
        anchor.name.startsWith('guard.')
    )
    assert.equal(posts.length, 4, label)
    for (const gate of gates) {
        const post = posts.find(
            (anchor) => anchor.name === `guard.${value(gate, 'direction')}`
        )
        assert.ok(post, label)
        const opening = JSON.parse(value(gate, 'opening'))
        const dx =
            Math.floor(post.x / 16) - opening.x - Math.floor(opening.w / 2)
        const dy =
            Math.floor(post.y / 16) - opening.y - Math.floor(opening.h / 2)
        const normal = WORLD_DIRECTIONS[value(gate, 'direction')]
        assert.equal(dx * normal.x + dy * normal.y, -1, label)
        assert.equal(Math.abs(dx * normal.y - dy * normal.x), 2, label)
        assert.equal(value(gate, 'openingWidth'), 7, label)
        for (const [x, y] of cells(opening)) {
            assert.equal(
                solid[y * 96 + x],
                0,
                `${label}: seven-tile gate opening`
            )
            assert.equal(
                visual[y * 96 + x],
                0,
                `${label}: unobstructed gate art`
            )
        }
    }
    for (const [cx, cy, dx, dy] of [
        [48, 12, 0, 1],
        [48, 67, 0, 1],
        [12, 40, 1, 0],
        [84, 40, 1, 0],
    ])
        for (let step = -3; step <= 3; step++)
            for (let side = -1; side <= 1; side++) {
                const x = cx + step * dx + (1 - dx) * side,
                    y = cy + step * dy + (1 - dy) * side
                assert.equal(
                    solid[y * 96 + x],
                    0,
                    `${label}: character passage through gate`
                )
                assert.equal(
                    layer(map, 'Paths and ponds').data[y * 96 + x],
                    pavingGid,
                    label
                )
            }
    const anchors = layer(map, 'City anchors').objects
    const supply = anchors.find(
        (entry) => value(entry, 'anchorId') === 'supply.food'
    )
    const shop = buildings.find(
        (entry) => value(entry, 'semanticId') === 'novogorod.shop'
    )
    assert.ok(supply, label)
    assert.equal(supply.x, value(shop, 'entryX'), label)
    assert.equal(supply.y, value(shop, 'entryY') + map.tileheight, label)
    const cart = anchors.find(
        (entry) => value(entry, 'anchorId') === MARKET_CART_ANCHOR
    )
    assert.ok(cart, `${label}: market cart anchor`)
    const cartObstacles = [
        ...layer(map, 'World interactions').objects,
        ...layer(map, 'Depth props').objects,
    ].map(tileRect)
    for (const point of [
        cart,
        cartApproachPoint(cart, 'right', 'front'),
        cartApproachPoint(cart, 'right', 'rear'),
    ]) {
        const index = Math.floor(point.y / 16) * 96 + Math.floor(point.x / 16)
        const footprint = tileRect(cartBounds(point, 'right'))
        assert.equal(solid[index], 0, `${label}: clear cart berth and approach`)
        assert.equal(
            layer(map, 'Paths and ponds').data[index],
            pavingGid,
            label
        )
        assert.ok(
            !cartObstacles.some((obstacle) => intersect(footprint, obstacle)),
            `${label}: no props in the cart berth or approaches`
        )
    }
    const graves = anchors.filter((entry) =>
        value(entry, 'anchorId')?.startsWith('spawn.grave-')
    )
    const cemetery = anchors.find(
        (entry) => value(entry, 'anchorId') === 'cemetery'
    )
    const plaza = anchors.find((entry) => value(entry, 'anchorId') === 'plaza')
    assert.equal(plaza.width, 160, label)
    assert.equal(plaza.height, 160, label)
    const chapel = buildings.find((entry) => value(entry, 'kind') === 'chapel')
    assert.equal(graves.length, 6, label)
    assert.equal(
        cemetery.x - chapel.x - chapel.width,
        32,
        `${label}: chapel/cemetery two-tile passage`
    )
    assert.equal(cemetery.y, chapel.y, label)
    const connected = reached(map, [
        Math.floor(graves[0].x / 16),
        Math.floor(graves[0].y / 16),
    ])
    const reachable = (x, y) =>
        assert.ok(
            connected.has(Math.floor(y / 16) * 96 + Math.floor(x / 16)),
            `${label}: reachable ${x}/${y}`
        )
    const props = layer(map, 'Depth props').objects
    const outdoorFurniture = props.filter((entry) =>
        /^(novogorod:bench:|novogorod:storage:)/u.test(
            value(entry, 'propId') ?? ''
        )
    )
    assert.equal(outdoorFurniture.length, 5, label)
    for (const [key, gids] of [
        ['bench:north', [217, 218]],
        ['bench:south', [217, 218]],
        ['storage:inn:tub', [199]],
        ['storage:baker:jar', [202]],
        ['storage:workshop:crate', [203]],
    ]) {
        const prop = outdoorFurniture.find(
            (entry) => value(entry, 'propId') === `novogorod:${key}`
        )
        assert.ok(prop, `${label}: ${key}`)
        assert.equal(prop.width, gids.length * 16, label)
        assert.equal(prop.height, 16, label)
        assert.deepEqual(JSON.parse(value(prop, 'tiles')), gids, label)
        assert.equal(value(prop, 'baseY'), prop.y + prop.height - 2, label)
        const { x, y, w } = tileRect(prop)
        const terrain = layer(map, 'Paths and ponds').data
        for (let dx = 0; dx < w; dx++) {
            assert.equal(solid[y * 96 + x + dx], 1, label)
            assert.notEqual(terrain[y * 96 + x + dx], pavingGid, label)
        }
        assert.ok(
            [
                [x - 1, y],
                [x + w, y],
                ...Array.from({ length: w }, (_, dx) => [
                    [x + dx, y - 1],
                    [x + dx, y + 1],
                ]).flat(),
            ].some(([px, py]) => {
                const cell = py * 96 + px
                return connected.has(cell) && terrain[cell] === pavingGid
            }),
            `${label}: accessible roadside furniture ${key}`
        )
        if (key === 'bench:north') assert.ok(prop.y < plaza.y, label)
        if (key === 'bench:south')
            assert.ok(prop.y >= plaza.y + plaza.height, label)
    }
    const portals = anchors.filter((entry) =>
        value(entry, 'anchorId')?.startsWith('portal.')
    )
    assert.equal(portals.length, 4, `${label}: city portal capacity`)
    for (const [index, portal] of portals.entries()) {
        const cell = Math.floor(portal.y / 16) * 96 + Math.floor(portal.x / 16)
        assert.equal(layer(map, 'Paths and ponds').data[cell], pavingGid, label)
        assert.ok(portal.x > plaza.x && portal.x < plaza.x + plaza.width, label)
        assert.ok(
            portal.y > plaza.y && portal.y < plaza.y + plaza.height,
            label
        )
        assert.ok(
            portals
                .slice(0, index)
                .every(
                    (other) =>
                        Math.hypot(portal.x - other.x, portal.y - other.y) >= 32
                ),
            label
        )
    }
    for (const grave of graves) {
        const cell = Math.floor(grave.y / 16) * 96 + Math.floor(grave.x / 16)
        assert.equal(solid[cell], 0, label)
        assert.equal(
            layer(map, 'Paths and ponds').data[cell],
            soilGid,
            `${label}: awakening on grave earth`
        )
        assert.ok(
            grave.x > cemetery.x && grave.x < cemetery.x + cemetery.width,
            label
        )
        assert.ok(
            grave.y > cemetery.y && grave.y < cemetery.y + cemetery.height,
            label
        )
        reachable(grave.x, grave.y)
    }
    for (const anchor of anchors.filter(
        (entry) =>
            entry.type === 'city_anchor' && value(entry, 'anchorId') !== 'bell'
    ))
        reachable(anchor.x, anchor.y)
    for (const building of buildings) {
        reachable(value(building, 'entryX'), value(building, 'entryY'))
        reachable(value(building, 'interiorX'), value(building, 'interiorY'))
        const x = Math.floor(value(building, 'entryX') / 16),
            y = Math.floor(value(building, 'entryY') / 16) + 1
        for (let dx = 0; dx < 2; dx++) {
            assert.equal(solid[y * 96 + x + dx], 0, label)
            assert.equal(
                layer(map, 'Paths and ponds').data[y * 96 + x + dx],
                pavingGid,
                `${label}: two-tile door approach`
            )
        }
    }
    for (const [x, y] of [
        [48, 0],
        [48, 79],
        [0, 40],
        [95, 40],
        [48, 40],
    ])
        reachable(x * 16 + 8, y * 16 + 8)
    assert.equal(
        layer(map, 'Grave sources').objects.length,
        0,
        `${label}: peaceful cemetery never spawns undead`
    )
    const bell = layer(map, 'World interactions').objects.find(
        (entry) => entry.type === 'bell'
    )
    assert.equal(value(bell, 'interactionId'), 'novogorod:memory-bell', label)
    assert.ok(
        bell.x > chapel.x && bell.x + bell.width < chapel.x + chapel.width,
        label
    )
    assert.ok(
        bell.y > chapel.y && bell.y + bell.height < chapel.y + chapel.height,
        label
    )
    assert.equal(
        layer(map, 'Building covers').data[
            Math.floor(bell.y / 16) * 96 + Math.floor(bell.x / 16)
        ] > 0,
        true,
        label
    )
    for (const object of layer(map, 'World interactions').objects) {
        const rectangle = tileRect(object)
        const adjacent = []
        for (let x = rectangle.x; x < rectangle.x + rectangle.w; x++)
            adjacent.push([x, rectangle.y - 1], [x, rectangle.y + rectangle.h])
        for (let y = rectangle.y; y < rectangle.y + rectangle.h; y++)
            adjacent.push([rectangle.x - 1, y], [rectangle.x + rectangle.w, y])
        assert.ok(
            adjacent.some(([x, y]) => connected.has(y * 96 + x)),
            `${label}: reachable interaction ${object.name}`
        )
    }
}

for (const style of ['grid', 'organic', 'ring'])
    test(`100 ${style} seeds preserve geometry, reachability and deterministic art`, () => {
        const layouts = new Set()
        for (let seed = 0; seed < 100; seed++) {
            const map = generateCity(`city-seed-${seed}`, style)
            const repeated = generateCity(`city-seed-${seed}`, style)
            const hash = (data) =>
                createHash('sha256').update(JSON.stringify(data)).digest('hex')
            assert.equal(
                hash(map),
                hash(repeated),
                `${style}/${seed}: reproducible complete map`
            )
            layouts.add(
                JSON.stringify(
                    layer(map, 'Buildings').objects.map((entry) => [
                        entry.x,
                        entry.y,
                    ])
                )
            )
            verify(map, style, `${style}/${seed}`)
        }
        assert.ok(layouts.size > 20, `${style}: real layout variation`)
    })
test('every checked fallback renders the same constraints and styles are chosen from the full pool', () => {
    const definition = WORLD_LOCATION_DEFINITIONS.find(
            (entry) => entry.id === CENTER_LOCATION_ID
        ),
        styles = new Set()
    for (const style of ['grid', 'organic', 'ring'])
        for (let seed = 0; seed < 8; seed++) {
            const map = generateWorldMap(definition, {
                seed,
                style,
                forceCityFallback: true,
            })
            assert.equal(value(map, 'cityLayoutFallback'), true)
            verify(map, style, `fallback/${style}/${seed}`)
        }
    for (let seed = 0; seed < 120; seed++) {
        const map = generateCity(seed)
        const chosen = value(map, 'cityStyle')
        styles.add(chosen)
        assert.deepEqual(
            generateCity(seed, chosen),
            map,
            'explicit chosen style reproduces default city'
        )
    }
    assert.deepEqual(styles, new Set(['grid', 'organic', 'ring']))
    assert.throws(() => generateCity('seed', 'unknown'), /Unknown city layout/)
    assert.throws(() => generateCity(''), /requires a seed/)
    assert.throws(() => generateCity(Number.NaN), /requires a seed/)
})
test('fortification sound bounds cover exactly the painted wall cells and leave gate openings free', () => {
    const map = generateCity('fortification-sound-footprints', 'grid')
    const objects = layer(map, 'Fortifications').objects
    const walls = objects.filter((object) => object.type === 'wall')
    assert.equal(walls.length, 8)
    assert.ok(walls.every((wall) => wall.width === 16 || wall.height === 16))
    assert.equal(new Set(objects.map(({ id }) => id)).size, objects.length)
    const wallCells = new Set(
        walls.flatMap((wall) => cells(tileRect(wall)).map(String))
    )
    const plannedCells = new Set(
        planFortifications().walls.map(([x, y]) => String([x, y]))
    )
    assert.deepEqual(wallCells, plannedCells)
    for (const gate of objects.filter((object) => object.type === 'gate')) {
        assert.ok(
            cells(JSON.parse(value(gate, 'opening'))).every(
                (cell) => !wallCells.has(String(cell))
            )
        )
    }
})

test('all shipped non-city region maps match their generated definitions', () => {
    for (const definition of WORLD_LOCATION_DEFINITIONS.filter(
        (entry) => entry.id !== CENTER_LOCATION_ID
    )) {
        const expected = JSON.parse(
            fs.readFileSync(
                new URL(
                    `../apps/frontend/public/game/map/${definition.id}.json`,
                    import.meta.url
                ),
                'utf8'
            )
        )
        assert.equal(
            JSON.stringify(generateWorldMap(definition)),
            JSON.stringify(expected),
            definition.id
        )
    }
})

test('only connected borders have a road, and outer dead ends leave four rows of grass', () => {
    const { ends } = planRegion()
    for (const definition of WORLD_LOCATION_DEFINITIONS) {
        const map = generateWorldMap(definition)
        const { width, height } = map
        const terrain = layer(map, 'Paths and ponds').data
        const roads = readRoadCells(value(map, 'roadCells'), width * height)
        const edges = [
            ['north', width, (offset, inset) => inset * width + offset],
            [
                'south',
                width,
                (offset, inset) => (height - 1 - inset) * width + offset,
            ],
            ['west', height, (offset, inset) => offset * width + inset],
            [
                'east',
                height,
                (offset, inset) => offset * width + width - 1 - inset,
            ],
        ]
        for (const [direction, length, cellAt] of edges) {
            const label = `${definition.id}/${direction}`
            const offsets = Array.from({ length }, (_, i) => i)
            const strip = (inset) =>
                offsets.filter((n) => roads.has(cellAt(n, inset)))
            const neighbor = worldLocationNeighbor(definition.id, direction)
            const linked = strip(0).length > 0
            if (!linked && !ends.has(endKey(definition.id, direction))) {
                assert.ok(
                    !layer(map, 'World interactions').objects.some(
                        (o) =>
                            value(o, 'nameMessageKey') ===
                            `authored.sign.${definition.id}-${direction}-road.name`
                    ),
                    label
                )
                for (let inset = 0; inset < 4; inset++)
                    assert.deepEqual(strip(inset), [], label)
                continue
            }
            assert.equal(linked, !!neighbor, label)
            const middle = Math.floor(length / 2)
            const centre = linked
                ? strip(0)[1]
                : strip(4).find((n) => Math.abs(n - middle) <= 6)
            assert.ok(Math.abs(centre - middle) <= 6, label)
            if (linked) {
                for (let inset = 0; inset < 4; inset++) {
                    assert.deepEqual(
                        strip(inset),
                        [centre - 1, centre, centre + 1],
                        label
                    )
                    for (const n of strip(inset)) {
                        const cell = cellAt(n, inset)
                        assert.equal(
                            layer(map, 'Collision').data[cell],
                            0,
                            label
                        )
                        assert.ok(terrain[cell] > 0, label)
                        // No end cap on a road that continues across the seam.
                        assert.equal(
                            terrain[cell],
                            terrain[cellAt(n, 1)],
                            label
                        )
                    }
                }
            } else {
                for (let offset = 0; offset < length; offset++) {
                    for (let inset = 0; inset < 4; inset++) {
                        const cell = cellAt(offset, inset)
                        assert.ok(
                            !roads.has(cell) &&
                                (terrain[cell] === 0 ||
                                    (Math.abs(offset - centre) > 1 &&
                                        terrain[cell] >= 110 &&
                                        terrain[cell] < 134)),
                            label
                        )
                    }
                }
            }
        }
    }
})

test('seeded countryside roads cross water only on bridges and avoid fields and obstacles', () => {
    const countryside = WORLD_LOCATION_DEFINITIONS.filter(
        ({ id }) => id !== CENTER_LOCATION_ID
    )
    for (const roadSeed of ['test', 'survey-sunset', 'road-network-autumn']) {
        const interiors = new Set()
        const styles = new Set()
        const ponds = new Set()
        const { ends } = planRegion(roadSeed)
        for (const definition of countryside) {
            const { id } = definition
            const map = generateWorldMap(definition, { roadSeed })
            const { width, height } = map
            const roads = readRoadCells(value(map, 'roadCells'), width * height)
            const terrain = layer(map, 'Paths and ponds').data
            const water = terrain.flatMap((gid, i) =>
                gid >= 110 && gid < 134 ? [i] : []
            )
            assert.ok(water.length > 0)
            ponds.add(water.join(','))
            const reachable = reached(map, [48, 40])
            for (const x of [20, 74])
                for (const y of [20, 60])
                    assert.ok(reachable.has(y * width + x), id)
            const collision = layer(map, 'Collision').data
            const planting = layer(map, 'Plantable ground').data
            const bridges = layer(map, 'Bridges')?.data ?? []
            for (const cell of water) {
                assert.equal(!!bridges[cell], roads.has(cell), id)
                assert.equal(!!collision[cell], !bridges[cell], id)
                assert.ok(!planting[cell], id)
            }
            for (const [cell, gid] of bridges.entries()) {
                if (gid)
                    assert.ok(
                        roads.has(cell) &&
                            terrain[cell] >= 110 &&
                            terrain[cell] < 134,
                        id
                    )
            }
            const connected = new Set([40 * width + 48])
            for (const cell of connected) {
                assert.ok(roads.has(cell), id)
                assert.ok(!collision[cell] && !planting[cell], id)
                const tile = terrain[cell]
                assert.ok(
                    bridges[cell] ||
                        (tile >= 38 && tile < 110) ||
                        tile === 512 + 25,
                    id
                )
                for (const next of [
                    cell - 1,
                    cell + 1,
                    cell - width,
                    cell + width,
                ])
                    if (
                        roads.has(next) &&
                        Math.abs((next % width) - (cell % width)) <= 1
                    )
                        connected.add(next)
            }
            assert.equal(connected.size, roads.size, id)
            const interior = [...roads].filter(
                (i) =>
                    i % width >= 12 &&
                    i % width < width - 12 &&
                    i >= 12 * width &&
                    i < (height - 12) * width
            )
            interiors.add(interior.join(','))
            styles.add(roadStyle(id, roadSeed))
            for (const [direction, { x, y }] of Object.entries(
                WORLD_DIRECTIONS
            )) {
                const key = `authored.sign.${id}-${direction}-road.name`
                const sign = layer(map, 'World interactions').objects.find(
                    (o) => value(o, 'nameMessageKey') === key
                )
                if (worldLocationNeighbor(id, direction)) {
                    const edge = [...roads].some((i) =>
                        x
                            ? i % width === (x < 0 ? 0 : width - 1)
                            : Math.floor(i / width) === (y < 0 ? 0 : height - 1)
                    )
                    assert.equal(!!sign, edge, key)
                    if (!edge) continue
                } else {
                    assert.equal(!!sign, ends.has(endKey(id, direction)), key)
                    if (!sign) continue
                    assert.equal(sign.name, 'Конец дороги')
                }
                const cell =
                    (sign.y / map.tileheight) * width + sign.x / map.tilewidth
                assert.ok(!roads.has(cell) && !collision[cell], key)
                assert.ok(
                    roads.has(cell + 3 * (Math.abs(x) * width + Math.abs(y))),
                    key
                )
            }
        }
        assert.equal(interiors.size, countryside.length)
        assert.ok(ponds.size >= countryside.length - 2)
        assert.deepEqual(styles, new Set(['crossroads', 'junctions', 'bypass']))
    }
})

test('a bend along the outer shore still has a path to camp', () => {
    for (const [id, roadSeed] of [
        ['map-4-2', 'seed-50'],
        ['map-2-0', 'seed-166'],
    ]) {
        const map = generateWorldMap(
            WORLD_LOCATION_DEFINITIONS.find((d) => d.id === id),
            { roadSeed }
        )
        const paths = readRoadCells(
            value(map, 'roadCells'),
            map.width * map.height
        )
        const walkable = reached(map, [48, 40])
        assert.ok(paths.has(40 * map.width + 48))
        for (const cell of paths) assert.ok(walkable.has(cell), id)
    }
})

test('all shipped and generated map interactions and buildings reference bilingual text', () => {
    const check = (map, id) => {
        for (const layer of map.layers.filter(({ name }) =>
            ['Buildings', 'City landmarks', 'World interactions'].includes(name)
        )) {
            for (const object of layer.objects) {
                const label = `${id}/${layer.name}/${object.id}`
                const nameKey = value(object, 'nameMessageKey')
                const textKey = value(object, 'textMessageKey')
                assert.equal(
                    worldSignMessages[nameKey]?.[0],
                    object.name,
                    label
                )
                assert.ok(worldSignMessages[nameKey]?.[1], label)
                if (object.type === 'sign') assert.ok(textKey, label)
                if (textKey) {
                    if (object.type !== 'landmark')
                        assert.equal(
                            worldSignMessages[textKey]?.[0],
                            value(object, 'text'),
                            label
                        )
                    assert.ok(worldSignMessages[textKey]?.[1], label)
                }
            }
        }
    }
    for (const definition of WORLD_LOCATION_DEFINITIONS) {
        check(readShipped(definition.id), definition.id)
        check(generateWorldMap(definition), `generated ${definition.id}`)
    }
    check(readShipped('map1'), 'map1')
})

test('the northern and abandoned western farms have accessible plots, barns and roads', () => {
    const check = (map, locationId, label) => {
        const hasFarm = locationId === FARM_LOCATION_ID
        const hasAbandonedFarm = locationId === ABANDONED_FARM_LOCATION_ID
        const expectedKinds = hasFarm
            ? ['farm']
            : hasAbandonedFarm
              ? ['abandoned_farm']
              : []
        const buildings = layer(map, 'Buildings')?.objects ?? []
        const landmarks = layer(map, 'City landmarks')?.objects ?? []
        const plots = layer(map, 'Farm plots')?.objects ?? []
        for (const objects of [buildings, landmarks]) {
            assert.deepEqual(
                objects
                    .map((object) => value(object, 'kind'))
                    .filter(
                        (kind) => kind === 'farm' || kind === 'abandoned_farm'
                    ),
                expectedKinds,
                label
            )
        }
        const expectedPlots = hasFarm
            ? FARM_PLOTS
            : hasAbandonedFarm
              ? ABANDONED_FARM_PLOTS
              : []
        assert.deepEqual(
            plots.map(({ x, y, ...object }) => ({
                id: value(object, 'plotId'),
                crop: value(object, 'crop'),
                position: { x, y },
            })),
            expectedPlots.map(({ id, crop, position }) => ({
                id,
                crop,
                position,
            })),
            label
        )

        const interactions = layer(map, 'World interactions').objects
        const doors = interactions.filter((object) => object.type === 'door')
        const solid = layer(map, 'Collision').data
        const structures = layer(map, 'Ruins').data
        const centerX = map.width / 2
        const centerY = map.height / 2
        const reachable = reached(map, [centerX, centerY])
        const expectedDoors = [['hamlet', 'locked']]
        if (hasFarm) expectedDoors.push(['farm-barn', 'open'])
        if (hasAbandonedFarm)
            expectedDoors.push(['abandoned-farm-barn', 'open'])
        assert.equal(doors.length, expectedDoors.length, label)
        for (const [id, state] of expectedDoors) {
            const door = doors.find(
                (object) =>
                    value(object, 'interactionId') ===
                    `${locationId}:door:${id}`
            )
            assert.ok(door, `${label}: ${id}`)
            const { x, y } = tileRect(door)
            const cell = y * map.width + x
            assert.equal(value(door, 'doorState'), state, label)
            assert.equal(Boolean(solid[cell]), state === 'locked', label)
            assert.deepEqual(
                door.properties.find(
                    (property) => property.name === 'doorAppearance'
                ),
                id === 'hamlet'
                    ? {
                          name: 'doorAppearance',
                          type: 'string',
                          value: 'facade',
                      }
                    : undefined,
                label
            )
            if (id === 'hamlet') {
                assert.equal(structures[cell], 512 + 85, label)
            }
            assert.ok(reachable.has(cell + map.width), label)
        }
        for (const { x, y } of plots) {
            const cell = Math.floor(y / 16) * map.width + Math.floor(x / 16)
            assert.ok(reachable.has(cell), `${label}: plot at ${x},${y}`)
        }
        if (hasAbandonedFarm) {
            const barn = buildings.find(
                (entry) => value(entry, 'kind') === 'abandoned_farm'
            )
            const pond = interactions.find(
                (object) =>
                    value(object, 'interactionId') ===
                    `${locationId}:water:pond:19:43`
            )
            assert.ok(pond, `${label}: western pond`)
            assert.equal(value(pond, 'pondLife'), true, label)
            assert.ok(
                interactions.every(
                    (object) =>
                        object.type === 'door' ||
                        !intersect(tileRect(object), tileRect(barn))
                ),
                `${label}: empty abandoned barn`
            )
            const sign = interactions.find(
                (object) =>
                    value(object, 'interactionId') ===
                    `${locationId}:sign:abandoned-farm`
            )
            assert.equal(sign?.type, 'sign', label)
            const { x, y } = tileRect(sign)
            assert.ok(reachable.has(y * map.width + x), `${label}: farm sign`)
        }
        for (const [x, y] of [
            [centerX, 0],
            [map.width - 1, centerY],
            [centerX, map.height - 1],
            [0, centerY],
        ]) {
            assert.ok(
                reachable.has(y * map.width + x),
                `${label}: edge ${x},${y}`
            )
        }
    }
    for (const definition of WORLD_LOCATION_DEFINITIONS.filter(
        (entry) => entry.biome === 'outskirts'
    )) {
        const { id } = definition
        check(generateWorldMap(definition), id, `generated ${id}`)
        check(readShipped(id), id, `shipped ${id}`)
    }
})

test('every settlement plan round-trips through the public blueprint model and emits the same complete parts', async () => {
    const { barnPlot, cityPlots } =
        await import('../contracts/src/cityPlots.ts')
    const { compilePlot, plotError, readPlotBlueprint } =
        await import('../contracts/src/construction.ts')
    const { plotCoverArt, plotPieceArt } =
        await import('../contracts/src/plotArt.ts')
    const map = generateCity('plot-geometry', 'organic')
    const props = layer(map, 'Depth props').objects
    const covers = layer(map, 'Building covers').data
    const collision = layer(map, 'Collision').data
    assert.equal(cityPlots.length, 11)
    for (const { key, blueprint } of [...cityPlots, barnPlot]) {
        assert.equal(plotError(blueprint), undefined, key)
        const decoded = readPlotBlueprint(JSON.parse(JSON.stringify(blueprint)))
        assert.deepEqual(decoded, blueprint, key)
        const parts = compilePlot(decoded)
        assert.equal(
            parts.filter(({ kind }) => kind === 'entrance').length,
            1,
            key
        )
        if (key === 'farm') continue
        const building = layer(map, 'Buildings').objects.find(
            (entry) => value(entry, 'semanticId') === `novogorod.${key}`
        )
        const { x, y } = tileRect(building)
        const originX = x - blueprint.house.x,
            originY = y - blueprint.house.y
        const expected = plotCoverArt(blueprint, true)
        const width = blueprint.house.width
        for (const [i, gid] of expected.entries()) {
            assert.equal(
                covers[
                    (y + Math.floor(i / width)) * map.width + x + (i % width)
                ],
                gid,
                key
            )
        }
        for (const piece of blueprint.pieces) {
            const { tiles, columns } = plotPieceArt(piece, blueprint)
            if (!tiles.length) continue
            const px = originX + piece.x,
                py = originY + piece.y
            const prop = props.find(
                (item) => item.x === px * 16 && item.y === py * 16
            )
            assert.ok(prop, piece.id)
            assert.deepEqual(JSON.parse(value(prop, 'tiles')), tiles, piece.id)
            for (const [i] of tiles.entries()) {
                const cell =
                    (py + Math.floor(i / columns)) * map.width +
                    px +
                    (i % columns)
                assert.equal(collision[cell], 1, piece.id)
            }
        }
    }
})

test('the editable chapel has the original paths, fenced yard and six ordinary headstones', async () => {
    const { cityPlots, editableCityBlueprint } =
        await import('../contracts/src/cityPlots.ts')
    const { plotCatalog, plotError, readPlotBlueprint } =
        await import('../contracts/src/construction.ts')
    const { plotPieceArt } = await import('../contracts/src/plotArt.ts')
    const chapel = cityPlots.find((plot) => plot.key === 'chapel')
    const plan = editableCityBlueprint(chapel)
    assert.equal(plotError(plan), undefined)
    assert.deepEqual(readPlotBlueprint(plan), plan)
    assert.notEqual(plan.house, chapel.blueprint.house)
    assert.notEqual(plan.pieces[0], chapel.blueprint.pieces[0])
    const yard = plan.pieces.slice(chapel.blueprint.pieces.length)
    for (const [kind, count] of [
        ['headstone', 6],
        ['fence', 36],
        ['path', 44],
    ]) {
        assert.equal(yard.filter((piece) => piece.kind === kind).length, count)
    }
    const map = generateCity('chapel-template', 'ring')
    const building = layer(map, 'Buildings').objects.find(
        (entry) => value(entry, 'semanticId') === 'novogorod.chapel'
    )
    const mapProps = layer(map, 'Depth props').objects
    for (const piece of yard) {
        const x = building.x / 16 - plan.house.x + piece.x
        const y = building.y / 16 - plan.house.y + piece.y
        const index = y * map.width + x
        assert.equal(
            layer(map, 'Collision').data[index],
            Number(plotCatalog[piece.kind].solid)
        )
        const { tiles } = plotPieceArt(piece, plan)
        if (piece.kind === 'path') {
            assert.equal(layer(map, 'Paths and ponds').data[index], tiles[0])
        } else {
            const item = mapProps.find(
                (prop) => prop.x === x * 16 && prop.y === y * 16
            )
            assert.deepEqual(JSON.parse(value(item, 'tiles')), tiles, piece.id)
        }
    }
})
