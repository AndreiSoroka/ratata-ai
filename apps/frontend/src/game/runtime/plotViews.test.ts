import {
    compilePlot,
    type PlotBlueprint,
    type PlotSnapshot,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'
import type { Engine } from 'excalibur'
import { afterEach, expect, it, vi } from 'vitest'

import { BuildingEntrances } from './buildingEntrances'
import { type MapVisibility, updateObstacleVisibility } from './mapVisibility'
import { PlotViews } from './plotViews'
import type { RenderedTiledMap } from './tiledMap'

vi.mock('excalibur', () => {
    class Actor {
        public readonly graphics = { isVisible: true, use: vi.fn<(graphic: unknown) => void>() }
        public readonly kill = vi.fn<() => void>()
        public constructor(public readonly options: unknown) {}
    }
    return {
        Actor,
        Canvas: class {
            public width: number
            public height: number
            public constructor(options: { width: number; height: number }) {
                this.width = options.width
                this.height = options.height
            }
        },
        Color: { fromHex: (value: string) => value },
        Font: class {},
        Label: Actor,
        vec: (x: number, y: number) => ({ x, y }),
    }
})

afterEach(() => vi.restoreAllMocks())

const blueprint: PlotBlueprint = {
    version: 1,
    name: 'Workshop',
    width: 10,
    height: 8,
    house: { x: 1, y: 1, width: 5, height: 6, doorX: 3, stone: false, red: true },
    pieces: [
        { id: 'table', kind: 'table', x: 2, y: 2 },
        { id: 'garden', kind: 'farm', x: 6, y: 2 },
    ],
}
const site: PlotSnapshot = {
    id: 'site',
    locationId: 'outskirts',
    x: 2,
    y: 1,
    marker: { x: 24, y: 56 },
    revision: 1,
    blueprint,
    built: [],
    stock: {},
    remaining: {},
    complete: false,
    canEdit: false,
    canWork: true,
    paused: false,
    plannerName: 'Architect',
    level: 1,
}
const ready = { ...site, complete: true, built: compilePlot(blueprint) }
const geometry = { width: 14, height: 11, tileWidth: 16, tileHeight: 16 }

it('adds only built solid footprints and reconciles closing, renovating and removing a plot', () => {
    const map: MapVisibility = { ...geometry, solid: Array<boolean>(154).fill(false) }
    map.solid[1] = true
    const solid = (x: number, y: number) => map.solid[y * map.width + x]
    const door: WorldObjectSnapshot = {
        id: 'door',
        kind: 'door',
        name: 'Door',
        depleted: false,
        position: { x: 88, y: 120 },
        bounds: { x: 80, y: 112, width: 16, height: 16 },
        door: { state: 'closed' },
    }
    updateObstacleVisibility(map, [], undefined, [], [site])
    expect(solid(3, 2)).toBe(false)
    updateObstacleVisibility(map, [], undefined, [door], [ready])
    expect(solid(3, 2)).toBe(true)
    expect(solid(5, 7)).toBe(true)
    expect([4, 5, 6].map((x) => solid(x, 3))).toEqual([true, true, true])
    expect(solid(8, 3)).toBe(false)
    expect(updateObstacleVisibility(map, [], undefined, [door], [ready])).toBe(false)
    updateObstacleVisibility(map, [], undefined, [], [ready])
    expect(solid(5, 7)).toBe(false)
    expect(solid(3, 2)).toBe(true)
    const moved = {
        ...ready,
        revision: 2,
        built: ready.built.map((piece) => (piece.id === 'table' ? { ...piece, y: 3 } : piece)),
    }
    updateObstacleVisibility(map, [], undefined, [], [moved])
    expect(solid(4, 3)).toBe(false)
    expect(solid(4, 4)).toBe(true)
    updateObstacleVisibility(map, [])
    expect(map.solid.filter(Boolean)).toHaveLength(1)
    expect(map.solid[1]).toBe(true)
})

it('reuses scene actors, uncovers the offset home on entry, and restores terrain after travel', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const actors: { kill: ReturnType<typeof vi.fn<() => void>>; options: unknown }[] = []
    const views = new PlotViews({
        add: (actor: (typeof actors)[number]) => actors.push(actor),
    } as unknown as Engine)
    const map = {
        buildings: [],
        footsteps: { ...geometry, surfaces: Array<string>(154).fill('grass') },
    } as unknown as RenderedTiledMap
    const outside = { x: 88, y: 130 }
    const inside = { x: 88, y: 90 }
    views.setMap(map)
    views.update(outside, [site])
    expect(views.buildings.coverStates()).toEqual([])
    expect(actors[1]?.options).toMatchObject({ pos: { x: 16, y: 40 } })
    views.update(outside, [ready])
    expect(views.buildings.coverStates()).toEqual([{ id: 'site', visible: true }])
    expect(views.buildings.hidesCharacter(inside)).toBe(true)
    expect(map.footsteps.surfaces[3 * geometry.width + 4]).toBe('wood')
    expect(map.footsteps.surfaces[5 * geometry.width + 10]).toBe('dirt')
    const count = actors.length
    views.update(inside, [ready])
    expect(actors).toHaveLength(count)
    expect(views.buildings.coverStates()).toEqual([{ id: 'site', visible: false }])
    views.dispose()
    expect(actors.every(({ kill }) => kill.mock.calls.length === 1)).toBe(true)
    expect(map.footsteps.surfaces.every((surface) => surface === 'grass')).toBe(true)
})

it('exposes world-space entrances only for covered buildings on the current map', () => {
    const entries = new BuildingEntrances()
    entries.replace('outskirts', [])
    expect(entries.read('outskirts', [site])).toEqual([])
    expect(entries.read('elsewhere', [ready])).toEqual([])
    expect(entries.read('outskirts', [ready])).toEqual([
        {
            id: site.id,
            name: blueprint.name,
            entry: { x: 88, y: 120 },
            bounds: { x: 48, y: 32, width: 80, height: 96 },
        },
    ])
})
