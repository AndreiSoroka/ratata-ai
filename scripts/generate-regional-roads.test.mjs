import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { readRoadCells } from '../apps/backend/src/game/navigationRoads.ts'
import {
    CENTER_LOCATION_ID,
    getWorldLocationDefinition,
    WORLD_LOCATION_DEFINITIONS,
    WORLD_LOCATION_ENGLISH_NAMES,
    worldLocationEnglishName,
    worldLocationId,
    worldLocationNeighbor,
} from '../contracts/src/world.ts'

import { borderKey, endKey, planRegion } from './regional-landscape.mjs'

const layer = (map, name) => map.layers.find((entry) => entry.name === name)
const property = (object, key) =>
    object.properties.find((entry) => entry.name === key)?.value

function roadSign(map, locationId, direction) {
    const key = `authored.sign.${locationId}-${direction}-road.name`
    const signs = layer(map, 'World interactions').objects.filter(
        (object) =>
            object.type === 'sign' && property(object, 'nameMessageKey') === key
    )
    assert.equal(signs.length, 1, key)
    return signs[0]
}

function assertEdgeRoad(map, direction, expected) {
    const { width, height } = map
    const terrain = layer(map, 'Paths and ponds').data
    const collision = layer(map, 'Collision').data
    const roads = readRoadCells(property(map, 'roadCells'), width * height)
    const { firstgid } = map.tilesets.find(({ source }) =>
        source.endsWith('/plains.json')
    )
    const { firstgid: waterGid } = map.tilesets.find(({ source }) =>
        source.endsWith('/water.json')
    )
    const x0 = direction === 'east' ? width - 1 : 0
    const stripe = Array.from({ length: height }, (_, y) => y).filter((y) =>
        roads.has(y * width + x0)
    )
    assert.equal(stripe.length, expected ? 3 : 0)
    for (let inset = 0; inset < 4; inset += 1) {
        const x = direction === 'east' ? width - 1 - inset : inset
        for (let y = 0; y < height; y += 1) {
            const cell = y * width + x
            const hasRoadTerrain =
                terrain[cell] >= firstgid && terrain[cell] < waterGid
            assert.equal(
                roads.has(cell),
                stripe.includes(y),
                `${direction} ${x},${y}`
            )
            assert.equal(
                hasRoadTerrain,
                stripe.includes(y),
                `${direction} ${x},${y}`
            )
            assert.equal(collision[cell], 0, `${direction} ${x},${y}`)
        }
    }
    return stripe
}

test('seeds vary the road network while preserving access to every territory and the four city gates', () => {
    const layouts = new Set()
    const basins = new Set()
    const riverRoutes = new Set()
    const outletCounts = new Set()
    const ends = new Set()
    for (let i = 0; i < 64; i++) {
        const seed = 'regional-layout-' + i
        const plan = planRegion(seed)
        assert.deepEqual(planRegion(seed), plan)
        assert.ok(plan.ends.size >= 3 && plan.ends.size <= 5)
        ends.add([...plan.ends].sort().join(','))
        basins.add(plan.basin.join(','))
        riverRoutes.add([...plan.rivers.keys()].sort().join(','))
        const starts = [...plan.rivers.keys()].filter(
            (id) => !plan.rivers.get(id).previous
        )
        assert.equal(starts.length, 2)
        for (const start of starts) {
            const route = new Set()
            let id = start
            let outlets = 0
            while (id) {
                assert.ok(!route.has(id))
                route.add(id)
                const { side, previous, next, outlet } = plan.rivers.get(id)
                if (outlet) {
                    assert.ok(!previous || !next)
                    outlets++
                }
                if (outlet || (previous && next))
                    assert.ok(
                        plan.roads.has(
                            borderKey(id, worldLocationNeighbor(id, side).id)
                        )
                    )
                id = next
            }
            assert.ok(route.size >= 3)
            outletCounts.add(outlets)
        }
        layouts.add([...plan.roads].sort().join(','))
        const reached = new Set([CENTER_LOCATION_ID])
        const degrees = new Set()
        for (const id of reached) {
            let exits = 0
            for (const side of ['east', 'west', 'north', 'south']) {
                const adjacent = worldLocationNeighbor(id, side)
                if (!adjacent || !plan.roads.has(borderKey(id, adjacent.id)))
                    continue
                reached.add(adjacent.id)
                exits++
            }
            if (id === CENTER_LOCATION_ID) assert.equal(exits, 4)
            degrees.add(exits)
        }
        assert.equal(reached.size, WORLD_LOCATION_DEFINITIONS.length)
        assert.ok(degrees.has(1) && degrees.has(2) && degrees.has(3))
        assert.ok(plan.roads.size >= WORLD_LOCATION_DEFINITIONS.length)
        assert.equal(plan.basin.length, 4)
        assert.ok(plan.lakes.size > 0)
        for (const lake of plan.lakes) assert.ok(!plan.roads.has(lake))
    }
    assert.equal(layouts.size, 64)
    assert.equal(basins.size, 4)
    assert.ok(ends.size > 32)
    assert.ok(riverRoutes.size > 16)
    assert.deepEqual(outletCounts, new Set([0, 1]))
})

test('adding a territory across the region edge connects roads and names both destinations', async () => {
    const center = getWorldLocationDefinition(CENTER_LOCATION_ID)
    const border = WORLD_LOCATION_DEFINITIONS.filter(
        ({ row }) => row === center.row
    ).reduce((eastmost, location) =>
        location.column > eastmost.column ? location : eastmost
    )
    assert.equal(worldLocationNeighbor(border.id, 'east'), undefined)

    const shippedMap = JSON.parse(
        readFileSync(
            new URL(
                `../apps/frontend/public/game/map/${border.id}.json`,
                import.meta.url
            ),
            'utf8'
        )
    )
    assertEdgeRoad(shippedMap, 'east', false)
    const oldSign = roadSign(shippedMap, border.id, 'east')
    assert.equal(oldSign.name, 'Конец дороги')
    assert.equal(property(oldSign, 'text'), 'Дальше живут драконы.')

    const neighbor = {
        id: worldLocationId(border.column + 1, border.row),
        column: border.column + 1,
        row: border.row,
        name: 'Речной перевал',
        biome: 'wilds',
        dangerLevel: border.dangerLevel + 1,
    }

    // Load the authored sign catalog after extending the world in this test process.
    WORLD_LOCATION_DEFINITIONS.push(neighbor)
    WORLD_LOCATION_ENGLISH_NAMES[neighbor.id] = 'River Pass'
    const { generateWorldMap } = await import('./generate-map.mjs')
    const { worldSignMessages } =
        await import('../contracts/src/worldSignText.ts')

    const existingMap = generateWorldMap(border)
    const newMap = generateWorldMap(neighbor)
    assert.deepEqual(
        assertEdgeRoad(existingMap, 'east', true),
        assertEdgeRoad(newMap, 'west', true)
    )
    for (const [map, location, direction, destination] of [
        [existingMap, border, 'east', neighbor],
        [newMap, neighbor, 'west', border],
    ]) {
        assert.equal(worldLocationNeighbor(location.id, direction), destination)
        const sign = roadSign(map, location.id, direction)
        const english = worldLocationEnglishName(destination.id)
        assert.equal(sign.name, destination.name)
        assert.equal(property(sign, 'text'), `Переход — ${destination.name}.`)
        assert.equal(
            worldSignMessages[property(sign, 'nameMessageKey')][1],
            english
        )
        assert.equal(
            worldSignMessages[property(sign, 'textMessageKey')][1],
            `Next area — ${english}.`
        )
    }

    assertEdgeRoad(newMap, 'east', false)
    assert.equal(
        layer(newMap, 'World interactions').objects.some(
            (o) =>
                property(o, 'nameMessageKey') ===
                `authored.sign.${neighbor.id}-east-road.name`
        ),
        planRegion().ends.has(endKey(neighbor.id, 'east'))
    )
})
