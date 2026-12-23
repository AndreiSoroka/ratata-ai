import assert from 'node:assert/strict'

import {
    CARTOGRAPHY_STARS,
    CENTER_LOCATION_ID,
    INVENTORY_CAPACITY,
    type Vector2,
} from '@my-game-ratata/contracts'
import { beforeAll, expect, it, vi } from 'vitest'

import { CartographyField } from '../src/game/cartographyField'
import type { CartographyNotice } from '../src/game/cartographySurvey'
import { cartographyRoomViewpoint } from '../src/game/cartographyWorld'
import { GameCharacter } from '../src/game/character'
import {
    createItemInstance,
    transferInventoryItem,
} from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { snapshotProfessionAction } from '../src/game/professionAction'
import type { GameRoom } from '../src/game/room'
import { handleRoomControl } from '../src/game/roomControl'
import { type ScenarioAccess, ScenarioService } from '../src/game/scenarios'
import { WorldLocations } from '../src/game/worldLocations'
import { WorldMaps } from '../src/game/worldMaps'

let maps: WorldMaps
let world: WorldLocations
beforeAll(() => {
    maps = new WorldMaps({ seed: 'cartography-field-fixtures' })
    world = new WorldLocations(
        maps.navigation(CENTER_LOCATION_ID),
        undefined,
        maps
    )
})

function actorAt(locationId: string, position: Vector2, id = 'cartographer') {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind: 'network_player',
        faction: 'peaceful',
        spawnPosition: position,
        locationId,
    })
}

function field(notice: CartographyNotice = () => undefined) {
    return new CartographyField(maps, (id) => world.get(id), notice)
}

function equipSupplies(actor: GameCharacter) {
    actor.inventory.push(
        createItemInstance('map_paper', 9),
        createItemInstance('quill'),
        createItemInstance('map_ink'),
        createItemInstance('map_ink')
    )
}

function viewpoints(actor: GameCharacter) {
    return maps.cartographyViewpoints(
        actor.locationId,
        actor,
        world.get(actor.locationId).navigation
    )
}

function citySurveyor(id = 'cartographer') {
    const actor = actorAt(CENTER_LOCATION_ID, { x: 0, y: 0 }, id)
    const [point, second, third] = viewpoints(actor)
    assert(point !== undefined && second !== undefined && third !== undefined)
    actor.position = { ...point.position }
    return { actor, point, second, third }
}

function surveyCommand(pointId: string, mapId?: string) {
    return {
        type: 'cartography',
        action: 'survey',
        pointId,
        ...(mapId === undefined ? {} : { mapId }),
    } as const
}

function survey(
    service: CartographyField,
    actor: GameCharacter,
    point: { id: string; position: Vector2 },
    mapId: string | undefined,
    at: number
) {
    actor.position = { ...point.position }
    service.start(actor, surveyCommand(point.id, mapId), at)
    service.advance(at + 3_000)
    return actor.inventory.find(({ itemId }) => itemId === 'cartographic_map')
        ?.instanceId
}

function completeArea(
    service: CartographyField,
    actor: GameCharacter,
    locationId: string,
    mapId: string | undefined,
    at: number
) {
    actor.locationId = locationId
    const points = viewpoints(actor).slice(0, 3)
    let target = mapId
    for (const [index, point] of points.entries()) {
        target = survey(service, actor, point, target, at + index * 3_100)
    }
    return target
}

it('records distinct surveys, uses physical supplies and gives the sheet to its new owner', () => {
    const service = field()
    const { actor, point: first, second, third } = citySurveyor()
    equipSupplies(actor)
    expect(service.view(actor)).toMatchObject({
        learned: false,
        maps: [],
        surveys: [],
    })
    expect(service.view(actor).pose).toBeUndefined()
    expect(survey(service, actor, first, undefined, 0)).toBeUndefined()
    service.learn(actor)
    const sheet = survey(service, actor, first, undefined, 4000)
    assert(sheet !== undefined)
    expect(service.view(actor).maps[0]).toMatchObject({
        coverage: 0,
        observations: { [CENTER_LOCATION_ID]: 1 },
    })
    expect(service.view(actor).surveys).toContainEqual({
        id: first.id,
        position: first.position,
        recordedOn: [sheet],
    })

    const bag = structuredClone(actor.inventory)
    survey(service, actor, first, sheet, 8000)
    expect(actor.inventory).toEqual(bag)
    const paperIndex = actor.inventory.findIndex(
        ({ itemId }) => itemId === 'map_paper'
    )
    expect(paperIndex).toBeGreaterThanOrEqual(0)
    actor.inventory.splice(paperIndex, 1)
    survey(service, actor, second, sheet, 12_000)
    survey(service, actor, third, sheet, 16_000)
    expect(service.view(actor).maps[0]).toMatchObject({
        coverage: 1,
        areas: [{ id: CENTER_LOCATION_ID }],
    })
    const reader = actorAt(CENTER_LOCATION_ID, third.position, 'reader')
    expect(
        transferInventoryItem(actor.inventory, reader.inventory, sheet)
            ?.instanceId
    ).toBe(sheet)
    expect(service.view(actor).maps).toEqual([])
    expect(service.view(reader).maps[0]).toMatchObject({
        instanceId: sheet,
        coverage: 1,
    })
    expect(service.view(reader).pose).toBeUndefined()
})

it('allows a personal flag in the same quarter on a shared sheet without inheriting practice', () => {
    const service = field()
    const author = citySurveyor('author')
    const { actor, point, second } = citySurveyor('recipient')
    for (const hero of [author.actor, actor]) {
        service.learn(hero)
        equipSupplies(hero)
    }
    const bag = structuredClone(actor.inventory)
    survey(service, actor, author.point, undefined, 0)
    expect(actor.inventory).toEqual(bag)
    expect(service.view(actor).surveys.map(({ id }) => id)).not.toContain(
        author.point.id
    )

    const sheet = survey(service, author.actor, author.point, undefined, 0)
    assert(sheet !== undefined)
    transferInventoryItem(author.actor.inventory, actor.inventory, sheet)
    actor.position = { ...point.position }
    expect(service.view(actor).surveys).toContainEqual({
        id: point.id,
        position: point.position,
        recordedOn: [],
    })
    survey(service, actor, point, sheet, 4_000)
    survey(service, actor, second, sheet, 8_000)
    expect(service.view(actor).maps[0]).toMatchObject({
        coverage: 1,
        observations: { [CENTER_LOCATION_ID]: 3 },
    })
    completeArea(service, actor, 'map-2-1', sheet, 12_000)
    expect(service.view(actor).maps[0]?.coverage).toBe(2)
    expect(
        actor.progression.constellations.opened.has(CARTOGRAPHY_STARS.fast)
    ).toBe(false)
})

it('retains a recorded flag and cancels an active survey when both flags move', () => {
    const service = field()
    const { actor, point, second } = citySurveyor('builder')
    service.learn(actor)
    equipSupplies(actor)
    const sheet = survey(service, actor, point, undefined, 0)
    assert(sheet !== undefined)
    const bag = structuredClone(actor.inventory)
    actor.position = { ...second.position }
    service.start(actor, surveyCommand(second.id, sheet), 4_000)
    expect(snapshotProfessionAction(actor, 4_001)?.kind).toBe('cartography')
    const navigation = world.get(actor.locationId).navigation
    const blocked = [point, second].map(({ position }) => {
        const { x, y } = navigation.worldToTile(position)
        return (y + 1) * navigation.grid.width + x + 1
    })
    try {
        for (const cell of blocked) {
            navigation.setPlotObstacle(cell, true)
        }
        service.advance(7_000)
        expect(actor.inventory).toEqual(bag)
        const current = viewpoints(actor)
        expect(current.map(({ id }) => id)).not.toContain(second.id)
        const moved = current.find(
            ({ recordId }) => recordId === point.recordId
        )
        assert(moved !== undefined && moved.id !== point.id)
        survey(service, actor, moved, sheet, 8_000)
        expect(actor.inventory).toEqual(bag)
        expect(service.view(actor).surveys).toContainEqual({
            id: moved.id,
            position: moved.position,
            recordedOn: [sheet],
        })
    } finally {
        for (const cell of blocked) {
            navigation.setPlotObstacle(cell, false)
        }
    }
})

it.each([
    {
        paper: false,
        nibs: 60,
        ink: 40,
        ru: 'бумаги (1 лист)',
        en: 'paper (1 sheet)',
    },
    {
        paper: true,
        nibs: 0,
        ink: 40,
        ru: 'прочности пера (1 ед.)',
        en: 'quill durability (1)',
    },
    { paper: true, nibs: 60, ink: 1, ru: 'чернил (1 ед.)', en: 'ink (1)' },
    {
        paper: false,
        nibs: 0,
        ink: 0,
        ru: 'бумаги (1 лист), прочности пера (1 ед.) и чернил (2 ед.)',
        en: 'paper (1 sheet), quill durability (1), and ink (2)',
    },
])(
    'reports the exact map supply shortage for $ru',
    ({ paper, nibs, ink, ru, en }) => {
        const notice = vi.fn<CartographyNotice>()
        const service = field(notice)
        const { actor, point } = citySurveyor()
        service.learn(actor)
        if (paper) {
            actor.inventory.push(createItemInstance('map_paper'))
        }
        actor.inventory.push(
            { ...createItemInstance('quill'), durability: nibs },
            { ...createItemInstance('map_ink'), durability: ink }
        )
        const bag = structuredClone(actor.inventory)
        expect(survey(service, actor, point, undefined, 1000)).toBeUndefined()
        expect(notice).toHaveBeenLastCalledWith(
            actor,
            `Для карты не хватает ${ru}.`,
            `The map needs more ${en}.`
        )
        expect(actor.inventory).toEqual(bag)
    }
)

it('reports a supply that became insufficient while preparing a drawing', () => {
    const notice = vi.fn<CartographyNotice>()
    const service = field(notice)
    const { actor, point } = citySurveyor()
    service.learn(actor)
    const ink = { ...createItemInstance('map_ink'), durability: 2 }
    actor.inventory.push(
        ink,
        createItemInstance('map_paper'),
        createItemInstance('quill')
    )
    service.start(actor, surveyCommand(point.id), 1000)
    expect(snapshotProfessionAction(actor, 1001)?.kind).toBe('cartography')
    ink.durability = 1
    const bag = structuredClone(actor.inventory)
    service.advance(4000)
    expect(notice).toHaveBeenLastCalledWith(
        actor,
        'Для карты не хватает чернил (1 ед.).',
        'The map needs more ink (1).'
    )
    expect(actor.inventory).toEqual(bag)
})

it('interrupts active work on movement, damage and departure without charging', () => {
    const service = field()
    const { actor, point } = citySurveyor()
    service.learn(actor)
    equipSupplies(actor)
    const bag = structuredClone(actor.inventory)
    const command = surveyCommand(point.id)
    service.start(actor, command, 1000)
    expect(snapshotProfessionAction(actor, 1001)?.kind).toBe('cartography')
    service.interrupt(actor)
    expect(snapshotProfessionAction(actor, 1002)).toBeUndefined()
    service.start(actor, command, 4000)
    actor.applyDamage(1, 4500)
    service.advance(7000)
    expect(actor.inventory).toEqual(bag)
    service.start(actor, command, 8000)
    actor.locationId = 'map-2-1'
    service.advance(11_000)
    expect(actor.inventory).toEqual(bag)
})

it('keeps a survey when inputs release or update their movement mode', () => {
    const service = field()
    const { actor, point } = citySurveyor()
    const room = { cartography: { field: service } } as GameRoom
    const scenarios = new ScenarioService({} as ScenarioAccess)
    equipSupplies(actor)
    service.learn(actor)
    service.start(actor, surveyCommand(point.id), 1000)
    handleRoomControl(
        actor,
        { type: 'movement_mode', mode: 'sneaking' },
        room,
        1100
    )
    handleRoomControl(
        actor,
        { type: 'move_input', axis: { x: 0, y: 0 } },
        room,
        1200
    )
    scenarios.handle(actor, { type: 'release_input' }, room, 1300)
    expect(snapshotProfessionAction(actor, 1301)?.kind).toBe('cartography')
    service.advance(4000)
    expect(service.view(actor).maps[0]?.observations[CENTER_LOCATION_ID]).toBe(
        1
    )
})

it('opens stars through distinct fieldwork and keeps a copy independent of the original', () => {
    const notice = vi.fn<CartographyNotice>()
    const service = field(notice)
    const actor = actorAt(CENTER_LOCATION_ID, { x: 0, y: 0 })
    equipSupplies(actor)
    service.learn(actor)
    const sheet = completeArea(service, actor, 'map-2-2', undefined, 1000)
    if (sheet === undefined) {
        throw new Error('Expected a surveyed sheet')
    }
    completeArea(service, actor, 'map-2-1', sheet, 12_000)
    expect(service.view(actor).canCopy).toBe(false)
    expect(
        actor.progression.constellations.opened.has(CARTOGRAPHY_STARS.fast)
    ).toBe(true)
    completeArea(service, actor, 'map-2-0', sheet, 24_000)
    expect(service.view(actor).canCopy).toBe(true)
    const supplyCount = actor.inventory.length
    while (actor.inventory.length < INVENTORY_CAPACITY) {
        actor.inventory.push(createItemInstance('torch'))
    }
    const bag = structuredClone(actor.inventory)
    service.reproduce(actor, [sheet], false, 34_000)
    expect(notice).toHaveBeenLastCalledWith(
        actor,
        'Для нового листа нужно место в сумке.',
        'Make room in your bag for the new sheet.'
    )
    expect(actor.inventory).toEqual(bag)
    actor.inventory.splice(supplyCount)
    service.reproduce(actor, [sheet], false, 35_000)
    completeArea(service, actor, 'map-1-2', sheet, 36_000)
    const [original, copy] = service.view(actor).maps
    expect(original?.coverage).toBe(4)
    expect(copy?.coverage).toBe(3)
    expect(copy?.instanceId).not.toBe(original?.instanceId)
})

it('validates request IDs and quantities at the socket boundary', () => {
    const parse = (payload: object) =>
        parseClientMessage(JSON.stringify({ type: 'cartography', ...payload }))
    expect(parse({ action: 'sketch' }).message).toBeUndefined()
    expect(parse({ action: 'sketch', pointId: 'room' }).message).toMatchObject({
        action: 'sketch',
        pointId: 'room',
    })
    expect(
        parse({ action: 'merge', mapIds: ['a', 'a'] }).message
    ).toBeUndefined()
    expect(
        parse({ action: 'sell', mapId: 'm', revision: '1:2', expectedTotal: 7 })
            .message
    ).toBeUndefined()
    expect(
        parse({
            action: 'buy_supply',
            itemId: 'food',
            quantity: 1,
            expectedTotal: 2,
            requestId: 'a',
        }).message
    ).toBeUndefined()
    expect(
        parse({
            action: 'buy_supply',
            itemId: 'map_paper',
            quantity: 2,
            expectedTotal: 4,
            requestId: 'a',
        }).message
    ).toMatchObject({ action: 'buy_supply', itemId: 'map_paper', quantity: 2 })
})

it('sketches a dungeon room at its own flag and opens the dungeon branch', () => {
    const service = field()
    const floor = maps.dungeons[0]
    if (floor === undefined) {
        throw new Error('Expected a dungeon')
    }
    const location = world.get(floor.id)
    const room = location.cartographyRooms?.find(
        ({ secret }) => secret !== true
    )
    if (room === undefined) {
        throw new Error('Expected a normal room')
    }
    const flag = cartographyRoomViewpoint(location, room)
    if (flag === undefined) {
        throw new Error('Expected a flag on a walkable room tile')
    }
    const actor = actorAt(floor.id, flag.position)
    equipSupplies(actor)
    service.learn(actor)
    expect(service.view(actor).surveys).toEqual([{ ...flag, recordedOn: [] }])
    service.start(
        actor,
        { type: 'cartography', action: 'sketch', pointId: 'other-room' },
        1000
    )
    expect(snapshotProfessionAction(actor, 1000)).toBeUndefined()
    service.start(
        actor,
        { type: 'cartography', action: 'sketch', pointId: flag.id },
        1000
    )
    service.advance(1999)
    expect(service.view(actor).maps).toEqual([])
    service.advance(2000)
    expect(service.view(actor).maps[0]).toMatchObject({
        coverage: 1,
        kind: 'dungeon',
        floors: [{ floor: floor.floor, rooms: [{ id: room.id }] }],
    })
    expect(service.view(actor).surveys[0]?.recordedOn).toEqual([
        service.view(actor).maps[0]?.instanceId,
    ])
    expect(
        actor.progression.constellations.opened.has(CARTOGRAPHY_STARS.dungeon)
    ).toBe(true)
})

it('merges compatible original sheets into a single new copy and retains the originals', () => {
    const service = field()
    const first = actorAt('map-2-2', { x: 0, y: 0 })
    const second = actorAt('map-2-1', { x: 0, y: 0 }, 'partner')
    for (const actor of [first, second]) {
        equipSupplies(actor)
        service.learn(actor)
    }
    const a = completeArea(service, first, 'map-2-2', undefined, 1000)
    const b = completeArea(service, second, 'map-2-1', undefined, 1000)
    if (a === undefined || b === undefined) {
        throw new Error('Expected two surveyed sheets')
    }
    expect(
        transferInventoryItem(second.inventory, first.inventory, b)
    ).toBeDefined()
    const before = structuredClone(first.inventory)
    service.reproduce(first, [a, b], true, 11_000)
    expect(first.inventory).toEqual(before)
    first.progression.constellations.opened.add(CARTOGRAPHY_STARS.merge)
    service.reproduce(first, [a, b], true, 12_000)
    const [left, right, merged] = service.view(first).maps
    expect(left).toMatchObject({ instanceId: a, coverage: 1 })
    expect(right).toMatchObject({ instanceId: b, coverage: 1 })
    expect(merged).toMatchObject({
        coverage: 2,
        areas: [{ id: 'map-2-2' }, { id: 'map-2-1' }],
        observations: {},
    })
})
