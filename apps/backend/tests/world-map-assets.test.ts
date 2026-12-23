import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    CENTER_LOCATION_ID,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { readTiledMap } from '../src/game/navigationGrid'
import { readRoadCells } from '../src/game/navigationRoads'
import { GameRoom } from '../src/game/room'
import { resolveWorldSeed, WorldMaps } from '../src/game/worldMaps'
import { readWorldObjects } from '../src/game/worldObjectData'
import { createFetchHandler } from '../src/server'

const mapRoot = fileURLToPath(
    new URL('../../frontend/public/game/map', import.meta.url)
)
beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.stubEnv('GAME_MAP_ROOT', undefined)
})
afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

function publishedLandscape(maps: WorldMaps, id: string) {
    const asset = maps.asset(maps.epoch, id)
    assert(asset !== undefined)
    expect(asset.body).not.toContain(maps.seed)
    const map = readTiledMap(JSON.parse(asset.body))
    const encoded = map.properties?.find(({ name }) => name === 'roadCells')
    assert(typeof encoded?.value === 'string' && encoded.value.length > 0, id)
    assert.deepEqual(
        readRoadCells(encoded.value, map.width * map.height),
        maps.navigation(id).grid.roads,
        id
    )
    const ponds = readWorldObjects(map, id)
        .filter(({ waterSource }) => waterSource === 'pond')
        .map((pond) => pond.id)
        .sort()
    if (id !== CENTER_LOCATION_ID) {
        expect(ponds.length, id).toBeGreaterThan(0)
    }
    return { roads: encoded.value, ponds }
}

function fixture(seed = 'map-http', epoch = 'epoch-A') {
    const maps = new WorldMaps({ seed, epoch, mapRoot })
    const room = new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
    })
    const fetch = async (url: string, options?: RequestInit) => {
        const response = await createFetchHandler(room)(
            new Request(`http://backend${url}`, options)
        )
        if (response === undefined) {
            throw new Error('Expected HTTP map response')
        }
        return response
    }
    return { maps, room, fetch, asset: room.navigation.summary.asset }
}

describe('one in-memory map source for the whole region', () => {
    it('reproduces the landscape across epochs and moves roads and ponds for another seed', () => {
        const first = new WorldMaps({ seed: 'road-network-spring', epoch: 'a' })
        const repeat = new WorldMaps({ seed: first.seed, epoch: 'b' })
        const other = new WorldMaps({ seed: 'road-network-autumn', epoch: 'c' })
        for (const { id } of first.surfaceLocations) {
            const landscape = publishedLandscape(first, id)
            expect(publishedLandscape(repeat, id), id).toEqual(landscape)
            expect(repeat.navigation(id).summary.asset.revision, id).toBe(
                first.navigation(id).summary.asset.revision
            )
            if (id !== CENTER_LOCATION_ID) {
                const changed = publishedLandscape(other, id)
                expect(changed.roads, id).not.toBe(landscape.roads)
                expect(changed.ponds, id).not.toEqual(landscape.ponds)
            }
        }
    })

    it('uses the same country fixtures from mapRoot and GAME_MAP_ROOT outside the seeded city', () => {
        const first = new WorldMaps({
            seed: 'reproducible-city',
            epoch: 'first',
            mapRoot,
        })
        vi.stubEnv('GAME_MAP_ROOT', mapRoot)
        const second = new WorldMaps({
            seed: 'reproducible-city',
            epoch: 'second',
        })
        expect(first.asset('first', CENTER_LOCATION_ID)?.body).toBe(
            second.asset('second', CENTER_LOCATION_ID)?.body
        )
        expect(
            first.navigation(CENTER_LOCATION_ID).summary.asset.revision
        ).toBe(second.navigation(CENTER_LOCATION_ID).summary.asset.revision)
        expect(first.navigation(CENTER_LOCATION_ID).summary.asset.url).not.toBe(
            second.navigation(CENTER_LOCATION_ID).summary.asset.url
        )
        for (const { id } of WORLD_LOCATION_DEFINITIONS) {
            if (id === CENTER_LOCATION_ID) {
                continue
            }
            const asset = first.asset('first', id)
            assert(asset !== undefined)
            expect(second.asset('second', id)?.body).toBe(asset.body)
            expect(JSON.parse(asset.body)).toEqual(
                JSON.parse(
                    fs.readFileSync(path.join(mapRoot, `${id}.json`), 'utf8')
                )
            )
        }
        const different = new WorldMaps({
            seed: 'another-city',
            epoch: 'third',
            mapRoot,
        })
        expect(different.asset('third', CENTER_LOCATION_ID)?.revision).not.toBe(
            first.asset('first', CENTER_LOCATION_ID)?.revision
        )
    })

    it('uses map anchors for resources, people and navigation instead of old city coordinates', () => {
        const { room, maps } = fixture()
        try {
            const navigation = room.navigation
            const nodes = room
                .adventureForWorkers()
                .resourceSnapshot(CENTER_LOCATION_ID)
            expect(nodes.some((node) => node.kind === 'scrap')).toBe(false)
            expect(
                navigation.grid.cityAnchors?.['resource.scrap']
            ).toBeUndefined()
            const fiber = nodes.find((entry) => entry.kind === 'fiber')
            expect(fiber?.position).toEqual(
                navigation.grid.cityAnchors?.['resource.fiber']
            )
            const plants = nodes.filter((entry) => entry.kind === 'herbs')
            expect(plants).toHaveLength(9)
            for (const plant of plants) {
                expect(plant.id).toMatch(/^plant:[a-f0-9]{20}$/u)
                expect(
                    navigation.isSolidTile(
                        navigation.worldToTile(plant.position)
                    )
                ).toBe(false)
            }
            expect(room.getCharacter('npc_friendly_girl_1')?.position).toEqual(
                navigation.grid.cityAnchors?.['service.guild']
            )
            expect(room.getCharacter('npc_cleric_1')?.position).toEqual(
                navigation.grid.cityAnchors?.['service.chapel']
            )
            for (const { id } of WORLD_LOCATION_DEFINITIONS) {
                const snapshot = room.snapshot(1000, id)
                expect(snapshot.serverEpoch).toBe('epoch-A')
                expect(snapshot.location?.map.asset).toEqual(
                    maps.navigation(id).summary.asset
                )
            }
        } finally {
            room.stop()
        }
    })

    it('keeps simultaneously created worlds independent', () => {
        const first = fixture('independent-one', 'one')
        const second = fixture('independent-two', 'two')
        try {
            expect(first.room.navigation).not.toBe(second.room.navigation)
            expect(first.asset.revision).not.toBe(second.asset.revision)
            expect(first.maps.asset('two', CENTER_LOCATION_ID)).toBeUndefined()
            expect(second.maps.asset('one', CENTER_LOCATION_ID)).toBeUndefined()
        } finally {
            first.room.stop()
            second.room.stop()
        }
    })
})

describe('epoch-scoped public map assets', () => {
    it('serves the exact source used by simulation with public CORS and immutable revision caching', async () => {
        const f = fixture()
        try {
            const response = await f.fetch(f.asset.url, {
                headers: { origin: 'http://localhost:4173' },
            })
            expect(response.status).toBe(200)
            expect(response.headers.get('access-control-allow-origin')).toBe(
                '*'
            )
            expect(response.headers.get('cache-control')).toContain('immutable')
            expect(response.headers.get('etag')).toBe(`"${f.asset.revision}"`)
            const body = await response.text()
            expect(body).toBe(f.maps.asset('epoch-A', CENTER_LOCATION_ID)?.body)
            const parsed = JSON.parse(body) as { width: number; height: number }
            expect(parsed).toMatchObject({ width: 96, height: 80 })
            const cached = await f.fetch(f.asset.url, {
                headers: { 'if-none-match': `"${f.asset.revision}"` },
            })
            expect(cached.status).toBe(304)
            expect(await cached.text()).toBe('')
            const head = await f.fetch(f.asset.url, { method: 'HEAD' })
            expect(head.status).toBe(200)
            expect(await head.text()).toBe('')
        } finally {
            f.room.stop()
        }
    })

    it('rejects old epochs, unknown locations, traversal and mutation methods', async () => {
        const f = fixture()
        try {
            for (const url of [
                '/world/maps/old-epoch/map-2-2.json',
                '/world/maps/epoch-A/map-99-99.json',
                '/world/maps/epoch-A/%2e%2e%2fsecret.json',
            ]) {
                expect((await f.fetch(url)).status).toBe(404)
            }
            expect(
                (await f.fetch(f.asset.url, { method: 'POST' })).status
            ).toBe(405)
            expect(
                (await f.fetch(f.asset.url, { method: 'OPTIONS' })).status
            ).toBe(204)
        } finally {
            f.room.stop()
        }
    })
})

it('generates a fresh seed only when none is configured and validates explicit seeds', () => {
    expect(resolveWorldSeed()).not.toBe(resolveWorldSeed())
    expect(resolveWorldSeed('specified seed')).toBe('specified seed')
    for (const value of ['', '   ', 'x'.repeat(257), 'a\0b']) {
        expect(() => resolveWorldSeed(value)).toThrow('GAME_WORLD_SEED')
    }
})
