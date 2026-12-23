import {
    CENTER_LOCATION_ID,
    compilePlot,
    minimumPlotLevel,
    plotAreas,
    type PlotBlueprint,
    plotCost,
    plotError,
    type PlotPiece,
    readPlotBlueprint,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import {
    operationCost,
    practiceFor,
    recordConstruction,
} from '../src/game/constructionPractice'
import { parseClientMessage } from '../src/game/messages'
import { PlotPlacementRules } from '../src/game/plotPlacement'
import { WorldLocations } from '../src/game/worldLocations'
import { chestHero, chestNavigation } from './chestTestHelpers'
import { required } from './containerTestHelpers'

const field = required(worldLocationNeighbor(CENTER_LOCATION_ID, 'east')).id
const chest: PlotPiece = { id: 'box', kind: 'chest', x: 0, y: 0 }
const yard: PlotBlueprint = {
    version: 1,
    width: 6,
    height: 6,
    name: 'Двор',
    pieces: [chest],
}
const house = {
    x: 1,
    y: 1,
    width: 5,
    height: 5,
    doorX: 3,
    red: false,
    stone: false,
}
const design: PlotBlueprint = { ...yard, house }
const placement = {
    type: 'plot_place',
    locationId: field,
    x: 5,
    y: 6,
    requestId: 'sample',
    blueprint: yard,
}

it('derives plot level from the whole yard, independently of the house', () => {
    expect(minimumPlotLevel(design)).toBe(0)
    expect(minimumPlotLevel({ ...design, width: 7 })).toBe(1)
    expect(
        minimumPlotLevel({ ...design, house: { ...house, stone: true } })
    ).toBe(3)
    for (const [level, side] of [6, 8, 10, 12, 15, 20].entries()) {
        const height = level === 5 ? 15 : side
        expect(minimumPlotLevel({ ...yard, width: side, height })).toBe(level)
        expect(plotAreas[level]).toBe(side * height)
    }
    expect(plotError({ ...yard, width: 20, height: 16 })).toBeDefined()
    expect(plotError({ ...yard, width: 20, height: 15 })).toBeUndefined()
})
it('validates whole footprints, doors, partitions and unreachable rooms', () => {
    const plan = (...pieces: PlotPiece[]) => plotError({ ...design, pieces })
    expect(plan({ id: 'outside', kind: 'bed', x: 0, y: 0 })).toBeDefined()
    expect(plan({ ...chest, x: 3, y: 4 })).toBeDefined()
    expect(plan(chest, { ...chest, x: 1 })).toBeDefined()
    expect(plan({ id: 'farm', kind: 'farm', x: 4, y: 0 })).toBeDefined()
    const wall: PlotPiece[] = [2, 3, 4].map((x) => ({
        kind: 'partition',
        id: String(x),
        x,
        y: 3,
    }))
    expect(plan(...wall)).toBeDefined()
    expect(
        plan(
            ...wall.map((p) =>
                p.x === 3 ? { ...p, kind: 'door' as const } : p
            )
        )
    ).toBeUndefined()
    expect(
        plan({ kind: 'window', id: 'glass', x: 2, y: 1 }, chest)
    ).toBeUndefined()
    expect(plotCost(compilePlot(design))).toEqual({
        stone: 2,
        wood: 18,
        brushwood: 4,
    })
})
it('strips spoofed costs and owner data, rejects hidden city pieces and untrusted IDs', () => {
    const parse = (data: unknown) =>
        parseClientMessage(JSON.stringify(data)).message
    expect(
        parse({
            ...placement,
            ownerId: 'someone',
            blueprint: {
                ...yard,
                free: true,
                pieces: [{ ...chest, cost: {}, stone: true }],
            },
        })
    ).toEqual(placement)
    for (const kind of [
        'wall',
        'roof',
        'entrance',
        'constructor',
        '__proto__',
        'tower',
    ]) {
        expect(
            readPlotBlueprint({ ...yard, pieces: [{ ...chest, kind }] })
        ).toBeUndefined()
    }
    expect(parse({ ...placement, x: 1.2 })).toBeUndefined()
    expect(
        parse({
            ...placement,
            blueprint: { ...yard, pieces: [{ ...chest, id: '@roof' }] },
        })
    ).toBeUndefined()
    expect(
        parse({
            type: 'plot_answer',
            requestId: '1',
            proposalId: 'x',
            accept: 1,
        })
    ).toBeUndefined()
    expect(
        parse({ type: 'plot_work', requestId: 'x', plotId: 'p', revision: 0 })
    ).toBeUndefined()
})
it('awards completed work only once and keeps planner milestones separate from worker speed', () => {
    const planner = chestHero('planner'),
        builder = chestHero('builder')
    const receipts = new Set<string>()
    for (let i = 0; i < 60; i++) {
        const piece = { ...chest, id: String(i) }
        recordConstruction(builder, planner, receipts, piece)
        recordConstruction(builder, planner, receipts, piece)
        if (i === 3) {
            expect(operationCost(builder)).toEqual({
                duration: 1600,
                energy: 4,
            })
        }
        if (i === 11) {
            expect(operationCost(builder)).toEqual({
                duration: 1600,
                energy: 3,
            })
        }
        if (i === 29) {
            expect(operationCost(builder)).toEqual({
                duration: 1200,
                energy: 3,
            })
        }
    }
    expect(operationCost(builder)).toEqual({ duration: 1200, energy: 2 })
    expect(practiceFor(planner)).toMatchObject({
        planning: 1,
        plannerLevel: 1,
        building: 0,
    })
    expect(practiceFor(builder)).toMatchObject({
        building: 60,
        builderLevel: 4,
        planning: 0,
    })
    expect(
        planner.progression.constellations.opened.has('artisan.planner.1')
    ).toBe(true)
    expect(
        builder.progression.constellations.opened.has('artisan.builder.4')
    ).toBe(true)
    for (const kind of ['oven', 'furnace', 'farm', 'roof'] as const) {
        recordConstruction(builder, planner, receipts, {
            ...chest,
            id: kind,
            kind,
        })
    }
    expect(practiceFor(planner)).toMatchObject({ planning: 4, plannerLevel: 2 })
})

function terrain(treePhase: 'ready' | 'stump' = 'ready') {
    const world = new WorldLocations(chestNavigation('plot-checks'))
    const nav = world.get(field).navigation
    const actor = chestHero('planner', nav.tileToWorld({ x: 5, y: 5 }))
    actor.locationId = field
    const position = nav.tileToWorld({ x: 9, y: 8 })
    const adventure = new AdventureService({
        now: () => 0,
        worldObjects: [],
        navigationForLocation: (id) => world.get(id).navigation,
        resourceNodes: [
            {
                id: 'oak',
                kind: 'wood',
                source: 'tree',
                remaining: treePhase === 'stump' ? 0 : 2,
                locationId: field,
                position,
                phase: treePhase,
            },
        ],
    })
    const rules = new PlotPlacementRules(world, adventure, new Map())
    const check = (blueprint = yard) =>
        rules.check(actor, { ...placement, blueprint }, 0)
    return { nav, rules, actor, check }
}
it('keeps untouched vegetation, rejects a footprint until cleared and protects roads across the yard', () => {
    const { nav, actor, check, rules } = terrain()
    expect(check().ok).toBe(true)
    expect(check(design)).toMatchObject({
        message: 'Дерево занимает место запланированной детали.',
        blocked: [{ x: 4, y: 2 }],
    })
    expect(check({ ...yard, width: 7 }).ok).toBe(false)
    nav.grid.roads = new Set([10 * nav.grid.width + 10])
    expect(check(design)).toMatchObject({
        message: 'Участок заходит на дорогу.',
        blocked: [
            { x: 4, y: 2 },
            { x: 5, y: 4 },
        ],
    })
    // Outside the map, a negative column can alias a road index on the previous row.
    nav.grid.roads = new Set([placement.y * nav.grid.width - 6])
    expect(rules.check(actor, { ...placement, x: -6 }, 0)).toMatchObject({
        ok: false,
        message: 'На участке есть препятствие.',
    })
    nav.grid.roads = new Set()
    expect(rules.check(actor, { ...placement, x: 2 }, 0)).toMatchObject({
        ok: false,
        message: 'На участке есть препятствие.',
    })
    actor.locationId = CENTER_LOCATION_ID
    expect(
        rules.check(actor, { ...placement, locationId: CENTER_LOCATION_ID }, 0)
            .ok
    ).toBe(false)
})
it('identifies a stump that needs clearing', () => {
    const { check } = terrain('stump')
    expect(check(design)).toMatchObject({
        ok: false,
        message: 'Пень занимает место запланированной детали.',
        blocked: [{ x: 4, y: 2 }],
    })
})

it('rejects fencing off an accessible tile even on an otherwise vacant yard', () => {
    const { check } = terrain()
    const pieces: PlotPiece[] = [
        [1, 2],
        [2, 1],
        [2, 3],
        [3, 2],
    ].map(([x, y], i) => ({
        id: String(i),
        kind: 'fence',
        x: required(x),
        y: required(y),
    }))
    expect(check({ ...yard, pieces }).message).toContain('проходы')
})

it('leaves access to solid resources even when the final walkable approach would be a fence', () => {
    const { nav, check } = terrain()
    nav.grid.solid[8 * nav.grid.width + 9] = true
    const pieces: PlotPiece[] = [
        [3, 2],
        [4, 1],
        [4, 3],
        [5, 2],
    ].map(([x, y], i) => ({
        id: String(i),
        kind: 'fence',
        x: required(x),
        y: required(y),
    }))
    expect(check({ ...yard, pieces }).message).toContain('проходы')
    expect(check({ ...yard, pieces: pieces.slice(1) }).ok).toBe(true)
})
