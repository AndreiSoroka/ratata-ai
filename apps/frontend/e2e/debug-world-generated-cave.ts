import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
    type DungeonSize,
    type GameEventPayload,
    type ServerMessage,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { debugDungeonDefinitions } from '../../../scripts/generate-debug-dungeons.mjs'
import { generateDungeonFloors, readDungeonFloorSize } from '../../../scripts/generate-dungeons.mjs'
import { equipDebugMerchantGear, recordEvents } from './debug-world-dungeon-fixtures'
import { debugTestSeed, defaultDebugTestSeed } from './debug-world-seed'
import {
    cross,
    currentDungeonRouteStart,
    type DungeonMap,
    dungeonPath,
    expectViewportFor,
    mapObjects,
    openDungeonDoorsTo,
    type Passage,
    property,
} from './dungeon-navigation'
import { crossDungeonPassage, generatedDungeonHazards } from './dungeon-route'
import { joinSocial } from './social-helpers'

const floors = [
    DEBUG_PROCEDURAL_CAVE_ID,
    ...[2, 3, 4, 5].map((floor) => `${DEBUG_PROCEDURAL_CAVE_ID}-floor-${floor}`),
]
const maximumRooms = { small: 5, medium: 7, large: 9 }

export async function exerciseGeneratedCave(
    page: Page,
    readMap: (page: Page) => Promise<DungeonMap>,
    depth = floors.length
) {
    const arrivals = recordDungeonArrivals(page)
    const events = recordEvents(page)
    const explorerId = await joinSocial(page, 'debug-cave-explorer')
    await expectViewportFor(page, CENTER_LOCATION_ID)
    if (depth > 2) await equipDebugMerchantGear(page, 'chainmail', 'body')
    const definitions = generatedCaveFloors()
    const sizes = new Map(definitions.map(({ id, floorSize }) => [id, floorSize]))
    const hazards = generatedDungeonHazards(definitions, debugTestSeed)
    const destinations = floors.slice(0, depth)
    const route = [...destinations, ...destinations.slice(0, -1).reverse(), CENTER_LOCATION_ID]
    const visited = new Map<string, DungeonSize>()
    for (const [leg, destination] of route.entries()) {
        await test.step(`Walk to ${destination}`, async () => {
            const map = await readMap(page)
            const passage = regularPassage(map, destination)
            const beforeCrossing = arrivals.length
            const previous = route[leg - 1]
            if (previous === undefined) {
                await cross(page, passage, 60_000)
            } else {
                await crossGeneratedPassage(page, map, passage, hazards.get(previous), {
                    explorerId,
                    locationId: previous,
                    events,
                })
            }
            await expectViewportFor(page, destination)
            if (destination !== CENTER_LOCATION_ID) {
                const arrived = await readMap(page)
                const size = readDungeonFloorSize(arrived)
                assert(size !== undefined, 'The map describes its actual floor size')
                expect(size).toBe(sizes.get(destination))
                expect(mapObjects(arrived, 'Dungeon rooms')).toHaveLength(maximumRooms[size])
                const publishedMap = await page.evaluate(
                    () => window.__ratataTest!.getState().location!.map
                )
                expect(publishedMap).toMatchObject({
                    width: arrived.width,
                    height: arrived.height,
                })
                const returnStair = reciprocalPassage(arrived, passage)
                // A change of location starts a new server snapshot stream.
                const arrival = arrivals.slice(beforeCrossing).find(({ id }) => id === destination)
                expect(arrival?.position).toEqual(stairArrival(returnStair))
                const previousSize = visited.get(destination)
                if (previousSize !== undefined) expect(size).toBe(previousSize)
                visited.set(destination, size)
            }
        })
    }
    if (debugTestSeed === defaultDebugTestSeed) {
        expect(new Set(visited.values()).size).toBeGreaterThan(1)
    }
    expect(await page.evaluate(() => window.__ratataTest!.getState().player?.id)).toBe(explorerId)
    return visited.size
}

function generatedCaveFloors() {
    const cave = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )
    assert(cave)
    return generateDungeonFloors(cave, { seed: debugTestSeed })
}

async function crossGeneratedPassage(
    page: Page,
    map: DungeonMap,
    passage: Passage,
    danger: ReadonlySet<number> | undefined,
    journey: { explorerId: string; locationId: string; events: readonly GameEventPayload[] }
) {
    if (danger?.size && (await routeCrossesHazard(page, map, passage, danger))) {
        await crossDungeonPassage(page, passage, danger, map)
    } else {
        await openDungeonDoorsTo(page, passage, map)
        await crossAfterStun(page, passage, journey)
    }
}

async function crossAfterStun(
    page: Page,
    { x, y }: Vector2,
    {
        explorerId,
        locationId,
        events,
    }: { explorerId: string; locationId: string; events: readonly GameEventPayload[] }
): Promise<void> {
    const navigate = () =>
        page.evaluate(
            (point) => window.__ratataTest!.navigate(point, { timeoutMs: 60_000, tolerance: 1 }),
            { x, y }
        )
    const before = events.length
    let result = await navigate()
    if (
        result.status === 'blocked' &&
        events
            .slice(before)
            .some(
                ({ kind, statusId, targetId }) =>
                    kind === 'status' && statusId === 'stun' && targetId === explorerId
            )
    ) {
        // A hit can cancel the server path. Wait out that stun and resume the same crossing.
        await expect
            .poll(() =>
                page.evaluate(() => {
                    const { location, player } = window.__ratataTest!.getState()
                    return {
                        locationId: location?.id,
                        alive: player?.alive,
                        stun: player?.cooldowns.stunMsLeft,
                    }
                })
            )
            .toEqual({ locationId, alive: true, stun: 0 })
        result = await navigate()
    }
    expect(result.status, result.reason).toBe('location_changed')
}

async function routeCrossesHazard(
    page: Page,
    map: DungeonMap,
    passage: Passage,
    hazards: ReadonlySet<number>
) {
    const { position, reveals } = await currentDungeonRouteStart(page)
    return dungeonPath(map, position, passage, reveals).some(({ x, y }) =>
        hazards.has(Math.floor(y / map.tileheight) * map.width + Math.floor(x / map.tilewidth))
    )
}

function recordDungeonArrivals(page: Page) {
    const arrivals: { id: string; position: Vector2 }[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        let playerId: string | undefined
        socket.on('framereceived', ({ payload }) => {
            const message = JSON.parse(String(payload)) as ServerMessage
            if (message.type === 'world_init') playerId = message.playerId
            if (message.type !== 'snapshot' || message.seq !== 0 || !playerId) return
            const { location, characters } = message.snapshot
            const player = characters.find(({ id }) => id === playerId)
            if (location && player) arrivals.push({ id: location.id, position: player.position })
        })
    })
    return arrivals
}

export async function exerciseGeneratedShortcut(
    page: Page,
    readMap: (page: Page) => Promise<DungeonMap>
) {
    await joinSocial(page, 'debug-stair-shortcut')
    const first = floors[0]!
    const hazards = generatedDungeonHazards(generatedCaveFloors(), debugTestSeed)
    await expectViewportFor(page, CENTER_LOCATION_ID)
    await cross(page, regularPassage(await readMap(page), first))
    await expectViewportFor(page, first)

    for (const [index, upper] of floors.slice(0, -2).entries()) {
        const map = await readMap(page)
        const down = mapObjects(map, 'Dungeon passages').find(
            (passage) =>
                property(passage, 'skipsFloor') === true &&
                property(passage, 'direction') === 'down'
        )
        if (down) {
            const lower = floors[index + 2]!
            expect(property(down, 'destinationLocationId')).toBe(lower)
            await useShortcut(page, readMap, map, down, upper, lower, hazards)
            return page.evaluate(() => window.__ratataTest!.getState().location?.floor)
        }
        const next = floors[index + 1]!
        const primary = regularPassage(map, next)
        await crossGeneratedPassage(page, map, primary, hazards.get(upper))
        await expectViewportFor(page, next)
    }

    throw new Error('The generated proving-ground cave has no stair that skips a floor')
}

function regularPassage(map: DungeonMap, destination: string): Passage {
    const passage = mapObjects(map, 'Dungeon passages').find(
        (object) =>
            property(object, 'destinationLocationId') === destination &&
            property(object, 'alternate') !== true
    )
    assert(passage, `Main passage to ${destination}`)
    return passage
}

function reciprocalPassage(map: DungeonMap, entry: Passage): Passage {
    const reciprocal = mapObjects(map, 'Dungeon passages').find(
        (passage) => property(passage, 'id') === property(entry, 'destinationPassageId')
    )
    assert(reciprocal, 'The destination has the entry’s matching stair')
    expect(property(reciprocal, 'destinationPassageId')).toBe(property(entry, 'id'))
    return reciprocal
}

async function useShortcut(
    page: Page,
    readMap: (page: Page) => Promise<DungeonMap>,
    map: DungeonMap,
    down: Passage,
    upper: string,
    lower: string,
    hazards: ReadonlyMap<string, ReadonlySet<number>>
) {
    expect(
        mapObjects(map, 'Dungeon passages').filter(
            (passage) => property(passage, 'direction') === 'down'
        )
    ).toHaveLength(3)
    await crossGeneratedPassage(page, map, down, hazards.get(upper))
    await expectViewportFor(page, lower)
    const lowerMap = await readMap(page)
    const up = reciprocalPassage(lowerMap, down)
    expect(property(up, 'skipsFloor')).toBe(true)
    expect(property(up, 'direction')).toBe('up')
    expect(property(up, 'destinationLocationId')).toBe(upper)
    await expectLanding(page, up)

    await crossGeneratedPassage(page, lowerMap, up, hazards.get(lower))
    await expectViewportFor(page, upper)
    await expectLanding(page, down)
}

async function expectLanding(page: Page, passage: Passage) {
    const position = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    expect(position).toEqual(stairArrival(passage))
}

function stairArrival(passage: Passage): Vector2 {
    const x = property(passage, 'arrivalX')
    const y = property(passage, 'arrivalY')
    assert(typeof x === 'number' && typeof y === 'number')
    return { x, y }
}
