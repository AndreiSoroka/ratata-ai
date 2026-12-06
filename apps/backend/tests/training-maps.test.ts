import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    CENTER_LOCATION_ID,
    readTrainingMapData,
    trainingAreaAt,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { distance } from '../src/game/math'
import { advanceCharacter } from '../src/game/movement'
import { movementSpeed } from '../src/game/movementNavigation'
import { loadNavigationService } from '../src/game/navigation'
import { playerSpawn } from '../src/game/spawns'
import { loadWorldObjects } from '../src/game/worldObjectData'

const mapRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../frontend/public/game/map'
)

function fixture() {
    return {
        width: 20,
        height: 20,
        tilewidth: 16,
        tileheight: 16,
        layers: [
            {
                name: 'Training grounds',
                objects: [
                    {
                        type: 'training_area',
                        x: 16,
                        y: 32,
                        width: 160,
                        height: 144,
                        properties: [{ name: 'areaId', value: 'yard' }],
                    },
                    {
                        type: 'training_dummy',
                        x: 136,
                        y: 104,
                        properties: [
                            { name: 'targetId', value: 'dummy' },
                            { name: 'areaId', value: 'yard' },
                            { name: 'visualId', value: 'training_dummy' },
                        ],
                    },
                ],
            },
        ],
    }
}

beforeEach(() => vi.stubGlobal('Bun', { env: {} }))
afterEach(() => vi.unstubAllGlobals())

describe('shared authored training semantics', () => {
    it('reads semantics without fence tiles or a city-specific location check', () => {
        const data = readTrainingMapData(fixture(), 'map-1-1')
        expect(data.areas).toEqual([
            {
                id: 'yard',
                locationId: 'map-1-1',
                bounds: { x: 16, y: 32, width: 160, height: 144 },
            },
        ])
        expect(data.targets).toEqual([
            {
                id: 'dummy',
                areaId: 'yard',
                locationId: 'map-1-1',
                position: { x: 136, y: 104 },
                visualId: 'training_dummy',
            },
        ])
        expect(
            readTrainingMapData({ ...fixture(), layers: [] }, 'other')
        ).toEqual({
            areas: [],
            targets: [],
        })
    })

    it('uses half-open inner bounds and requires the same location', () => {
        const { areas } = readTrainingMapData(fixture(), 'map-1-1')
        expect(trainingAreaAt(areas, 'map-1-1', { x: 16, y: 32 })?.id).toBe(
            'yard'
        )
        expect(
            trainingAreaAt(areas, 'map-1-1', { x: 175.9, y: 175.9 })?.id
        ).toBe('yard')
        expect(
            trainingAreaAt(areas, 'map-1-1', { x: 176, y: 80 })
        ).toBeUndefined()
        expect(
            trainingAreaAt(areas, 'map-1-1', { x: 80, y: 176 })
        ).toBeUndefined()
        expect(
            trainingAreaAt(areas, 'map-1-1', { x: 15.9, y: 80 })
        ).toBeUndefined()
        expect(
            trainingAreaAt(areas, 'map-2-2', { x: 80, y: 80 })
        ).toBeUndefined()
        expect(
            trainingAreaAt(areas, 'map-1-1', { x: NaN, y: 80 })
        ).toBeUndefined()
    })

    it.each([
        'duplicate ID',
        'outside area',
        'missing area',
        'unknown visual',
        'unknown object',
        'outside map',
        'zero bounds',
        'overlap',
    ])(
        'rejects %s instead of silently spawning an invalid target',
        (problem) => {
            const map = fixture()
            const objects = required(map.layers[0]).objects
            const area = required(objects[0])
            const target = required(objects[1])
            if (problem === 'duplicate ID') {
                required(target.properties[0]).value = 'yard'
            }
            if (problem === 'outside area') {
                target.x = 176
            }
            if (problem === 'missing area') {
                required(target.properties[1]).value = 'missing'
            }
            if (problem === 'unknown visual') {
                required(target.properties[2]).value = 'human'
            }
            if (problem === 'unknown object') {
                target.type = 'unsupported'
            }
            if (problem === 'outside map') {
                area.width = 400
            }
            if (problem === 'zero bounds') {
                area.height = 0
            }
            if (problem === 'overlap') {
                objects.push({
                    ...area,
                    properties: [{ name: 'areaId', value: 'second' }],
                })
            }
            expect(() => readTrainingMapData(map, 'map-1-1')).toThrow()
        }
    )
})

describe('Novogorod training ground placement', () => {
    it('connects the entrance landmark to its readable training sign', () => {
        const { navigation, fence, entranceY } = cityTrainingGround()
        const landmark = required(
            navigation.grid.landmarks?.find(({ kind }) => kind === 'training')
        )
        const sign = required(
            loadWorldObjects(CENTER_LOCATION_ID).find(
                ({ id }) => id === `${CENTER_LOCATION_ID}:training:sign-1`
            )
        )
        expect(landmark.position).toEqual(
            navigation.tileToWorld({ x: fence.west - 1, y: entranceY })
        )
        expect(sign).toMatchObject({
            kind: 'sign',
            name: landmark.name,
            bounds: {
                width: navigation.grid.tileWidth,
                height: navigation.grid.tileHeight,
            },
            textMessage: { key: 'authored.sign.training.text' },
        })
        expect(sign.text).toContain('Внутри ограды')
        const { x, y, width, height } = sign.bounds
        const signPosition = { x: x + width / 2, y: y + height / 2 }
        expect(
            navigation.findPathWorld(landmark.position, signPosition).at(-1)
        ).toEqual(signPosition)
    })

    it('keeps the yard footprint, stable identities, an eastern dummy and the exact map1 alias', () => {
        const { navigation, area, target, fence, entranceY } =
            cityTrainingGround()
        const { tileWidth, tileHeight } = navigation.grid
        expect(navigation.grid.training?.areas).toHaveLength(1)
        expect(navigation.grid.training?.targets).toHaveLength(1)
        expect(area).toMatchObject({
            id: `${CENTER_LOCATION_ID}:training:yard-1`,
            locationId: CENTER_LOCATION_ID,
            bounds: { width: 13 * tileWidth, height: 12 * tileHeight },
        })
        expect(target).toMatchObject({
            id: `${CENTER_LOCATION_ID}:training:dummy-1`,
            areaId: area.id,
            locationId: CENTER_LOCATION_ID,
            visualId: 'training_dummy',
        })
        expect(
            trainingAreaAt([area], CENTER_LOCATION_ID, target.position)
        ).toBe(area)
        const tile = navigation.worldToTile(target.position)
        expect(tile.x).toBeGreaterThan((fence.west + fence.east) / 2)
        expect(tile.y).toBe(entranceY)
        expect(target.position).toEqual(navigation.tileToWorld(tile))
        expect(loadNavigationService('map1').grid.training).toEqual(
            navigation.grid.training
        )
        expect(fs.readFileSync(path.join(mapRoot, 'map1.json'), 'utf8')).toBe(
            fs.readFileSync(
                path.join(mapRoot, `${CENTER_LOCATION_ID}.json`),
                'utf8'
            )
        )
    })

    it('blocks the complete perimeter except the three-tile west entrance', () => {
        const { navigation, target, fence, entranceY } = cityTrainingGround()
        const { west, east, north, south } = fence
        for (let x = west; x <= east; x++) {
            expect(navigation.isSolidTile({ x, y: north })).toBe(true)
            expect(navigation.isSolidTile({ x, y: south })).toBe(true)
        }
        for (let y = north + 1; y < south; y++) {
            expect(navigation.isSolidTile({ x: east, y })).toBe(true)
            expect(navigation.isSolidTile({ x: west, y })).toBe(
                Math.abs(y - entranceY) > 1
            )
            for (let x = west + 1; x < east; x++) {
                expect(navigation.isSolidTile({ x, y })).toBe(false)
                expect(
                    navigation.grid.plantable?.[y * navigation.grid.width + x]
                ).toBe(false)
            }
        }
        const blocked = navigation.tileToWorld({
            x: west - 1,
            y: entranceY - 3,
        })
        const { tileWidth } = navigation.grid
        expect(
            navigation.moveWithCollision(blocked, { x: 3 * tileWidth, y: 0 }).x
        ).toBeLessThan(west * tileWidth)
        const entrance = navigation.tileToWorld({ x: west - 1, y: entranceY })
        expect(
            navigation.moveWithCollision(entrance, { x: 3 * tileWidth, y: 0 })
        ).toEqual({ x: entrance.x + 3 * tileWidth, y: entrance.y })
        // Being outside does not by itself block ordinary ranged attacks: the
        // west opening preserves LOS; the other fence sections still block it.
        expect(navigation.hasLineOfSight(entrance, target.position)).toBe(true)
        const outsideEast = navigation.tileToWorld({
            x: east + 1,
            y: entranceY,
        })
        expect(navigation.hasLineOfSight(outsideEast, target.position)).toBe(
            false
        )
    })
})

it('walks from the ordinary spawn through the entrance to the dummy using shared movement', () => {
    const { navigation, target, fence, entranceY } = cityTrainingGround()
    const actor = new GameCharacter({
        id: 'training-route-player',
        nickname: 'Training route',
        archetype: 'human',
        controllerKind: 'network_player',
        spawnPosition: playerSpawn(navigation, 1),
    })
    const route = navigation.findPathWorld(actor.position, target.position)
    const deltaMs = 50
    const stepDistance = (movementSpeed(actor, navigation) * deltaMs) / 1000
    const ticks = route.reduce(
        (total, point, index) =>
            total +
            Math.ceil(
                distance(route[index - 1] ?? actor.position, point) /
                    stepDistance
            ),
        0
    )
    actor.setPath(route)
    let crossedEntrance = false
    for (let tick = 0; tick < ticks && actor.hasPath(); tick++) {
        advanceCharacter({
            character: actor,
            navigation,
            now: 1000 + tick * deltaMs,
            deltaMs,
        })
        const tile = navigation.worldToTile(actor.position)
        crossedEntrance ||=
            tile.x === fence.west && Math.abs(tile.y - entranceY) <= 1
    }
    expect(crossedEntrance).toBe(true)
    expect(actor.hasPath()).toBe(false)
    expect(actor.position).toEqual(target.position)
})

function cityTrainingGround() {
    const navigation = loadNavigationService()
    const { areas, targets } = required(navigation.grid.training)
    const area = required(areas[0])
    const target = required(targets[0])
    const { x, y, width, height } = area.bounds
    const first = navigation.worldToTile({ x, y })
    const last = navigation.worldToTile({ x: x + width - 1, y: y + height - 1 })
    const fence = {
        west: first.x - 1,
        east: last.x + 1,
        north: first.y - 1,
        south: last.y + 1,
    }
    return {
        navigation,
        area,
        target,
        fence,
        entranceY: Math.floor((first.y + last.y) / 2),
    }
}

function required<T>(value: T | undefined): T {
    if (value === undefined) {
        throw new Error('Missing test fixture')
    }
    return value
}
