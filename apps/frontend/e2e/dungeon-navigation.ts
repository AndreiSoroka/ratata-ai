import assert from 'node:assert/strict'

import type {
    ChestContainerSnapshot,
    DoorState,
    DungeonRevealSnapshot,
    Vector2,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

import { findPath } from '../../backend/src/game/pathfinding'
import {
    isInsideTravelZone,
    type TravelZone,
    travelZoneIntersectsBounds,
} from '../../backend/src/game/travelZone'
import { walkTo } from './world-navigation'

export interface Passage extends Vector2 {
    properties: { name: string; value: unknown }[]
    type: string
}
export interface DungeonMap {
    width: number
    height: number
    tilewidth: number
    tileheight: number
    layers: { name: string; objects?: Passage[]; data?: number[] }[]
    properties?: Passage['properties']
}

export type DungeonDoor = Passage & WorldObjectBounds

export async function expectViewportFor(page: Page, locationId: string): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const { connected, mapReady, snapshot } = window.__ratataTest!.getState()
                    return {
                        connected,
                        mapReady,
                        location: snapshot?.location?.id,
                        viewport: snapshot?.viewBounds !== undefined,
                    }
                }),
            { timeout: 15_000, message: `Receive a camera-filtered snapshot for ${locationId}` }
        )
        .toEqual({ connected: true, mapReady: true, location: locationId, viewport: true })
    await expect(page.getByRole('alert').filter({ hasText: 'Invalid viewport hint' })).toHaveCount(
        0
    )
}

export async function currentMap(
    page: Page,
    defaultBackendPort = process.env['RATATA_DEBUG_CORPSES_ONLY'] === '1' ? '3000' : '3500'
): Promise<DungeonMap> {
    await page.waitForFunction(() => {
        const state = window.__ratataTest!.getState()
        return state.mapReady && state.location?.map.asset.url
    })
    const assetPath = await page.evaluate(
        () => window.__ratataTest!.getState().location!.map.asset.url
    )
    const host = new URL(page.url()).hostname
    const port = process.env['E2E_BACKEND_PORT'] ?? defaultBackendPort
    const response = await page.request.get(`http://${host}:${port}${assetPath}`)
    expect(response.ok()).toBe(true)
    return (await response.json()) as DungeonMap
}

export function mapObjects(map: DungeonMap, layer: string): Passage[] {
    return map.layers.find(({ name }) => name === layer)?.objects ?? []
}

export function property(object: Passage, key: string): unknown {
    return object.properties.find(({ name }) => name === key)?.value
}

export function passageBounds(passage: Passage): WorldObjectBounds | undefined {
    const x = property(passage, 'triggerX')
    if (x === undefined) return undefined

    const y = property(passage, 'triggerY')
    const width = property(passage, 'triggerWidth')
    const height = property(passage, 'triggerHeight')
    assert(
        typeof x === 'number' &&
            typeof y === 'number' &&
            typeof width === 'number' &&
            typeof height === 'number',
        'The stair has a rectangular trigger'
    )
    return { x, y, width, height }
}

export async function currentPassage(
    page: Page,
    destination: string,
    backendPort?: string
): Promise<Passage> {
    const point = mapObjects(await currentMap(page, backendPort), 'Dungeon passages').find(
        (passage) => property(passage, 'destinationLocationId') === destination
    )
    expect(point, `Passage to ${destination}`).toBeDefined()
    return point!
}

export function playerLocation(page: Page) {
    return page.evaluate(() => window.__ratataTest!.getState().location?.id)
}

export async function expectAwayFromThreshold(page: Page, passage: Passage): Promise<void> {
    const point = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    const bounds = passageBounds(passage)
    if (bounds) {
        expect(
            point.x >= bounds.x &&
                point.x < bounds.x + bounds.width &&
                point.y >= bounds.y &&
                point.y < bounds.y + bounds.height
        ).toBe(false)
        return
    }
    expect(Math.hypot(point.x - passage.x, point.y - passage.y)).toBeGreaterThan(
        Number(property(passage, 'triggerRadius') ?? 7)
    )
}

export async function cross(page: Page, { x, y }: Vector2, timeoutMs = 30_000): Promise<void> {
    const result = await page.evaluate(
        ({ point, timeoutMs }) => window.__ratataTest!.navigate(point, { timeoutMs, tolerance: 1 }),
        { point: { x, y }, timeoutMs }
    )
    expect(result, result.reason).toMatchObject({ status: 'location_changed' })
}

export async function crossDungeon(page: Page, target: Vector2): Promise<void> {
    const underground = await page.evaluate(
        () => window.__ratataTest!.getState().location?.biome === 'dungeon'
    )
    if (underground) await openDungeonDoorsTo(page, target)
    await cross(page, target)
}

export function currentDungeonRouteStart(page: Page) {
    return page.evaluate(() => {
        const { player, snapshot } = window.__ratataTest!.getState()
        return { position: player!.position, reveals: snapshot?.dungeonReveals ?? [] }
    })
}

export function dungeonDoors(map: DungeonMap): DungeonDoor[] {
    return mapObjects(map, 'World interactions').filter(
        (object): object is DungeonDoor =>
            object.type === 'door' && property(object, 'doorAppearance') === 'dungeon'
    )
}

export async function openDungeonDoorsTo(
    page: Page,
    target: Vector2,
    map?: DungeonMap
): Promise<void> {
    map ??= await currentMap(page)
    const doors = dungeonDoors(map)
    if (doors.length === 0) return

    const { position, reveals } = await currentDungeonRouteStart(page)
    const path = dungeonPath(map, position, target, reveals)
    const opened = new Set<DungeonDoor>()
    for (const [index, cell] of path.entries()) {
        const door = doors.find(
            ({ x, y, width, height }) =>
                cell.x >= x && cell.x < x + width && cell.y >= y && cell.y < y + height
        )
        const previous = path[index - 1]
        if (!door || !previous || opened.has(door)) continue

        const id = String(property(door, 'interactionId'))
        if ((await dungeonDoorState(page, id)) !== 'open') {
            await walkTo(page, previous, 2)
            await setDungeonDoor(page, id, 'open')
        }
        opened.add(door)
    }
}

export function dungeonPath(
    map: DungeonMap,
    from: Vector2,
    to: Vector2,
    reveals: readonly DungeonRevealSnapshot[] = [],
    hazards?: ReadonlySet<number>
): Vector2[] {
    const { width, height, tilewidth: tileWidth, tileheight: tileHeight } = map
    const solid = map.layers.find(({ name }) => name === 'Collision')!.data!.map(Boolean)
    for (const { cells } of reveals) {
        for (const { index, solid: blocked } of cells) solid[index] = blocked
    }

    const otherStairs = mapObjects(map, 'Dungeon passages')
        .map(passageZone)
        .filter((zone) => !isInsideTravelZone(to, zone))
    const tile = ({ x, y }: Vector2) => ({
        x: Math.floor(x / tileWidth),
        y: Math.floor(y / tileHeight),
    })
    return findPath(
        {
            id: 'dungeon',
            solidLayerNames: ['Collision'],
            solid,
            width,
            height,
            tileWidth,
            tileHeight,
        },
        tile(from),
        tile(to),
        ({ x, y }) =>
            !hazards?.has(y * width + x) &&
            otherStairs.every(
                (zone) =>
                    !travelZoneIntersectsBounds(zone, {
                        x: x * tileWidth,
                        y: y * tileHeight,
                        width: tileWidth,
                        height: tileHeight,
                    })
            )
    ).map(({ x, y }) => ({ x: (x + 0.5) * tileWidth, y: (y + 0.5) * tileHeight }))
}

export function passageZone(position: Passage): TravelZone {
    const triggerBounds = passageBounds(position)
    return triggerBounds
        ? { position, triggerBounds }
        : { position, triggerRadius: Number(property(position, 'triggerRadius') ?? 7) }
}

export function dungeonDoorState(page: Page, id: string): Promise<DoorState | undefined> {
    return page.evaluate(
        (objectId) =>
            window
                .__ratataTest!.getState()
                .snapshot?.adventure?.worldObjects?.find((object) => object.id === objectId)?.door
                ?.state,
        id
    )
}

export async function setDungeonDoor(page: Page, id: string, action: 'open' | 'close') {
    await page.evaluate(
        ({ objectId, doorAction }) =>
            window.__ratataTest!.send({ type: 'world_interact', objectId, doorAction }),
        { objectId: id, doorAction: action }
    )
    await expect.poll(() => dungeonDoorState(page, id)).toBe(action === 'open' ? 'open' : 'closed')
}

export function currentDungeonContainer(page: Page) {
    return page.evaluate(() => window.__ratataTest!.getState().snapshot?.chest)
}

export async function openDungeonContainer(
    page: Page,
    chestId: string
): Promise<ChestContainerSnapshot> {
    const result = await page.evaluate(
        (chestId) =>
            window.__ratataTest!.act(
                { type: 'open_chest', chestId },
                { until: { type: 'chest', chestId } }
            ),
        chestId
    )
    expect(result.status, result.reason).toBe('condition_met')
    const chest = result.observation.chest
    assert(chest?.chestId === chestId, 'The requested container is open')
    return chest
}

export async function closeDungeonContainer(page: Page, chestId: string): Promise<void> {
    const result = await page.evaluate(
        (chestId) =>
            window.__ratataTest!.act(
                { type: 'close_chest', chestId },
                { until: { type: 'chest', chestId: null } }
            ),
        chestId
    )
    expect(result.status, result.reason).toBe('condition_met')
}
