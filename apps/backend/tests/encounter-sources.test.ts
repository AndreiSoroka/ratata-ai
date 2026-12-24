import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    CENTER_LOCATION_ID,
    encounterDifficulty,
    GRAVE_MAX_LIVING,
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
import { withDungeonEntrance } from './wildernessFixture'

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
        '$id keeps graves separate from wolves and binds initial skeletons near a descent',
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
            expect(sources).toHaveLength(1)
            const source = sources[0]
            if (source === undefined) {
                throw new Error('Missing grave source')
            }
            const props =
                map.layers.find((layer) => layer.name === 'Depth props')
                    ?.objects ?? []
            const prop = props.find(
                (candidate) =>
                    candidate.x + candidate.width / 2 === source.position.x &&
                    candidate.y + candidate.height / 2 === source.position.y
            )
            expect(prop).toBeDefined()
            expect(source.propId).toBe(
                prop === undefined
                    ? 'missing-rendered-prop'
                    : property(prop, 'propId')
            )
            expect(source.propId).toBe(`${location.id}:prop:55:35`)
            expect(
                JSON.parse(
                    String(prop === undefined ? '[]' : property(prop, 'tiles'))
                )
            ).toContain(204)
            expect(source.id).toBe(`${location.id}:grave:55:35`)
            const refuge = content.ashRefuge !== undefined
            for (const { character, graveSourceId } of enemies) {
                expect(character.archetype).toBe(refuge ? 'skeleton' : 'wolf')
                expect(graveSourceId).toBe(refuge ? source.id : undefined)
                expect(character.spawnLocationId).toBe(location.id)
            }
            const guards = createLocationEnemies(
                withDungeonEntrance(navigation),
                location
            )
            const skeletons = guards.filter(
                ({ character }) => character.archetype === 'skeleton'
            )
            expect(skeletons.length).toBeLessThanOrEqual(GRAVE_MAX_LIVING)
            for (const { character, graveSourceId } of skeletons) {
                expect(graveSourceId).toBe(source.id)
                expect(character.respawnPolicy).toBe('none')
                expect(
                    distance(character.position, source.position)
                ).toBeLessThanOrEqual(96)
            }
            const terrain =
                map.layers.find((layer) => layer.name === 'Paths and ponds')
                    ?.data ?? []
            const habitats = content.slimeHabitats
            expect(habitats.length).toBeGreaterThan(0)
            expect(
                guards.length === enemies.length &&
                    guards.every(
                        ({ character }) => character.archetype === 'skeleton'
                    )
            ).toBe(true)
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
    const original = read('map-0-0')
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
        expect(() => readEncounterData(map, 'map-0-0')).toThrow()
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
