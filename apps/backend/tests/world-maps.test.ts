import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    ABANDONED_FARM_LOCATION_ID,
    ABANDONED_FARM_PLOTS,
    CENTER_LOCATION_ID,
    FARM_PLOTS,
    FARM_SUPPLY_CHESTS,
    GRID_SIZE,
    isStorageKind,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAdventureResourceNodes } from '../src/game/adventureResources'
import { createCartographySurface } from '../src/game/cartographySurface'
import { CompanionService } from '../src/game/companions'
import { containsBuildingPoint } from '../src/game/mapBuildings'
import { loadNavigationService } from '../src/game/navigation'
import { readTiledMap } from '../src/game/navigationGrid'
import { findPath } from '../src/game/pathfinding'
import { createFriendlyGirl, playerSpawn } from '../src/game/spawns'
import { createSupportNpcs } from '../src/game/supportNpcs'
import { WorldInventory } from '../src/game/worldInventory'
import { createLocationEnemies } from '../src/game/worldSpawns'

const mapIds = WORLD_LOCATION_DEFINITIONS.map((location) => location.id)
const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../frontend/public/game/map'
)

afterEach(() => vi.unstubAllGlobals())

describe('explorable world maps', () => {
    it.each(mapIds)(
        '%s connects every spawn, chest and edge entrance with doors open',
        (id) => {
            vi.stubGlobal('Bun', { env: {} })
            const navigation = loadNavigationService(id)
            for (const door of navigation.grid.doors ?? []) {
                if (door.initialState === 'closed') {
                    navigation.setDoorState(door.id, 'open')
                }
            }
            const start = navigation.worldToTile(playerSpawn(navigation, 1))
            const definition = WORLD_LOCATION_DEFINITIONS.find(
                (location) => location.id === id
            )
            if (definition === undefined) {
                throw new Error('Missing region location')
            }
            const npcs = [
                ...(id === CENTER_LOCATION_ID
                    ? [
                          createFriendlyGirl(navigation),
                          ...createSupportNpcs(
                              navigation,
                              new CompanionService()
                          ),
                      ]
                    : []),
                ...createLocationEnemies(navigation, definition),
            ]
            const containers = new WorldInventory(navigation)
                .snapshotChests()
                .filter((chest) => !isStorageKind(chest.kind))
            const chests = containers.filter((chest) => chest.kind !== 'cart')
            const destinations = [
                ...[1, 2, 3, 4].map((index) =>
                    navigation.worldToTile(playerSpawn(navigation, index))
                ),
                ...npcs.map(({ character }) =>
                    navigation.worldToTile(character.position)
                ),
                ...containers.map((chest) =>
                    navigation.worldToTile(chest.position)
                ),
                ...[...FARM_PLOTS, ...ABANDONED_FARM_PLOTS]
                    .filter((plot) => plot.locationId === id)
                    .map((plot) => navigation.worldToTile(plot.position)),
                ...createAdventureResourceNodes()
                    .filter((node) => node.locationId === id)
                    .map((node) => navigation.worldToTile(node.position)),
                { x: 42, y: 45 },
                { x: 0, y: 40 },
                { x: 95, y: 40 },
                { x: 48, y: 0 },
                { x: 48, y: 79 },
            ]

            expect(navigation.grid.width).toBe(96)
            expect(navigation.grid.height).toBe(80)
            expect(chests).toHaveLength(
                5 +
                    FARM_SUPPLY_CHESTS.filter(
                        (chest) => chest.locationId === id
                    ).length
            )
            expect(chests[0]?.itemCount).toBe(1)
            for (const target of destinations) {
                expect(
                    navigation.isSolidTile(target),
                    `${id}: ${JSON.stringify(target)}`
                ).toBe(false)
                expect(findPath(navigation.grid, start, target).at(-1)).toEqual(
                    target
                )
            }
            const map = readTiledMap(
                JSON.parse(
                    fs.readFileSync(path.join(root, `${id}.json`), 'utf8')
                )
            )
            const { drawing } = createCartographySurface(
                definition,
                map,
                navigation,
                'edge-test'
            )
            const water = new Set(drawing.water)
            const checkEdge = (x: number, y: number) => {
                expect(navigation.isSolidTile({ x, y })).toBe(
                    water.has(y * map.width + x)
                )
            }
            for (let x = 0; x < 96; x += 1) {
                checkEdge(x, 0)
                checkEdge(x, 79)
            }
            for (let y = 0; y < 80; y += 1) {
                checkEdge(0, y)
                checkEdge(95, y)
            }
        }
    )

    it('keeps all region terrain layouts distinct and the legacy map centered', () => {
        const maps = mapIds.map((id) =>
            fs.readFileSync(path.join(root, `${id}.json`), 'utf8')
        )
        expect(new Set(maps).size).toBe(GRID_SIZE * GRID_SIZE)
        expect(fs.readFileSync(path.join(root, 'map1.json'), 'utf8')).toBe(
            maps[mapIds.indexOf(CENTER_LOCATION_ID)]
        )
    })
})

it('parses the abandoned western barn as an accessible empty building', () => {
    const navigation = loadNavigationService(ABANDONED_FARM_LOCATION_ID)
    const barn = navigation.grid.buildings?.find(
        (building) => building.kind === 'abandoned_farm'
    )
    if (barn === undefined) {
        throw new Error('Missing abandoned barn')
    }
    expect(barn.nameMessage?.key).toBe('authored.map.abandonedFarmBarn.name')
    const doorId = `${ABANDONED_FARM_LOCATION_ID}:door:abandoned-farm-barn`
    expect(
        navigation.grid.doors?.find((door) => door.id === doorId)?.initialState
    ).toBe('open')

    const start = navigation.worldToTile(playerSpawn(navigation, 1))
    const interior = navigation.worldToTile(barn.interior)
    expect(findPath(navigation.grid, start, interior).at(-1)).toEqual(interior)
    expect(
        new WorldInventory(navigation)
            .snapshotChests()
            .filter((chest) =>
                containsBuildingPoint(barn.bounds, chest.position)
            )
    ).toEqual([])
})
