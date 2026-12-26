import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    CENTER_LOCATION_ID,
    encounterDifficulty,
    GRAVE_MAX_LIVING,
    WESTERN_RUINS_LOCATION_ID,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    type EncounterMapObject,
    readEncounterData,
} from '../src/game/encounterData'
import { distance } from '../src/game/math'
import { loadNavigationService } from '../src/game/navigation'
import { createLocationEnemies } from '../src/game/worldSpawns'

interface SourceMap {
    width: number
    height: number
    tilewidth: number
    tileheight: number
    layers: Array<{
        name: string
        data?: number[]
        objects?: EncounterMapObject[]
    }>
}
const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../frontend/public/game/map'
)
function read(id: string): SourceMap {
    return JSON.parse(
        fs.readFileSync(path.join(root, `${id}.json`), 'utf8')
    ) as SourceMap
}
const property = (object: EncounterMapObject, name: string): unknown =>
    object.properties?.find((entry) => entry.name === name)?.value
beforeEach(() => vi.stubGlobal('Bun', { env: {} }))
afterEach(() => vi.unstubAllGlobals())

describe('semantic grave sources and natural-water habitats', () => {
    it.each(WORLD_LOCATION_DEFINITIONS)(
        '$id keeps the old grave only at the refuge on maps without descents',
        (location) => {
            const map = read(location.id)
            const navigation = loadNavigationService(location.id)
            const content = navigation.grid.encounters
            if (content === undefined) {
                throw new Error('Missing authored encounters')
            }
            const sources = content.graves
            const enemies = createLocationEnemies(navigation, location)
            expect(enemies).toHaveLength(
                Math.ceil(
                    encounterDifficulty(location.dangerLevel).enemyCount / 2
                )
            )
            if (location.id === CENTER_LOCATION_ID) {
                expect(sources).toEqual([])
                expect(content.slimeHabitats).toEqual([])
                return
            }
            const refuge = location.id === WESTERN_RUINS_LOCATION_ID
            expect(content.ashRefuge !== undefined).toBe(refuge)
            expect(sources).toHaveLength(refuge ? 1 : 0)
            const props =
                map.layers.find((layer) => layer.name === 'Depth props')
                    ?.objects ?? []
            const campProp = (row: number) =>
                props.find(
                    (prop) =>
                        property(prop, 'propId') ===
                        `${location.id}:prop:55:${String(row)}`
                )
            expect(campProp(36)).toBeDefined()
            const grave = campProp(35)
            const source = sources[0]
            if (refuge) {
                if (grave === undefined) {
                    throw new Error('Missing grave prop')
                }
                expect(property(grave, 'tiles')).toBe('[204]')
                expect(source).toMatchObject({
                    id: `${location.id}:grave:55:35`,
                    propId: property(grave, 'propId'),
                    position: {
                        x: grave.x + grave.width / 2,
                        y: grave.y + grave.height / 2,
                    },
                })
                expect(enemies.length).toBeLessThanOrEqual(GRAVE_MAX_LIVING)
            } else {
                expect(grave).toBeUndefined()
                expect(navigation.isSolidTile({ x: 55, y: 35 })).toBe(false)
            }
            for (const { character, graveSourceId } of enemies) {
                expect(character.archetype).toBe(refuge ? 'skeleton' : 'wolf')
                expect(graveSourceId).toBe(source?.id)
                expect(character.spawnLocationId).toBe(location.id)
                expect(character.respawnPolicy).toBe('none')
                if (source !== undefined) {
                    expect(
                        distance(character.position, source.position)
                    ).toBeLessThanOrEqual(96)
                }
            }
            const terrain =
                map.layers.find((layer) => layer.name === 'Paths and ponds')
                    ?.data ?? []
            const habitats = content.slimeHabitats
            expect(habitats.length).toBeGreaterThan(0)
            for (const { x: shoreX, y: shoreY, water } of habitats) {
                const position = { x: shoreX, y: shoreY }
                const { x, y } = navigation.worldToTile(position)
                const tile = navigation.worldToTile(water)
                expect(Math.abs(tile.x - x) + Math.abs(tile.y - y)).toBe(1)
                const waterGid = terrain[tile.y * map.width + tile.x]
                expect(waterGid).toBeGreaterThanOrEqual(110)
                expect(waterGid).toBeLessThan(134)
                expect(navigation.isSolidTile(tile)).toBe(true)
                expect(navigation.isSolidTile({ x, y })).toBe(false)
                expect(
                    navigation
                        .findPathWorld(
                            { x: 48 * 16 + 8, y: 40 * 16 + 8 },
                            position
                        )
                        .at(-1)
                ).toEqual(position)
            }
            expect(
                new Set(
                    enemies.map(
                        ({ character }) =>
                            `${String(character.position.x)}:${String(character.position.y)}`
                    )
                ).size
            ).toBe(enemies.length)
        }
    )
})

it('rejects unsupported, duplicate, unrendered or off-map source metadata', () => {
    const original = read(WESTERN_RUINS_LOCATION_ID)
    for (const variant of [
        'unknown',
        'duplicate',
        'missing-prop',
        'outside',
    ] as const) {
        const map = structuredClone(original)
        const layer = map.layers.find((entry) => entry.name === 'Grave sources')
        const source = layer?.objects?.[0]
        if (source === undefined || layer?.objects === undefined) {
            throw new Error('Missing metadata fixture')
        }
        if (variant === 'unknown') {
            source.type = 'invented'
        }
        if (variant === 'duplicate') {
            layer.objects.push(structuredClone(source))
        }
        if (variant === 'missing-prop') {
            source.properties =
                source.properties?.filter((entry) => entry.name !== 'propId') ??
                []
        }
        if (variant === 'outside') {
            source.x = -1
        }
        expect(() =>
            readEncounterData(map, WESTERN_RUINS_LOCATION_ID)
        ).toThrow()
    }
})

it('rejects a shoreline with missing or unrelated water coordinates', () => {
    const map = read('map-0-0')
    const shore = map.layers.find(({ name }) => name === 'Slime habitats')
        ?.objects?.[0]
    const x = shore?.properties?.find(({ name }) => name === 'waterX')
    if (x === undefined) {
        throw new Error('Missing shoreline')
    }
    for (const value of [undefined, '1', 0, 3.5, map.width]) {
        x.value = value
        expect(() => readEncounterData(map, 'map-0-0')).toThrow()
    }
})
