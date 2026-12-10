import {
    CENTER_LOCATION_ID,
    type PlotBlueprint,
    type PlotCommand,
    plotMaterials,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { afterEach, expect } from 'vitest'

import { GameCharacter } from '../src/game/character'
import { addInventoryItems, createItemInstance } from '../src/game/inventory'
import { advanceCharacter } from '../src/game/movement'
import { snapshotProfessionAction } from '../src/game/professionAction'
import { GameRoom } from '../src/game/room'
import { WorldMaps } from '../src/game/worldMaps'
import { chestNavigation } from './chestTestHelpers'
import { required } from './containerTestHelpers'

const locationId = required(
    worldLocationNeighbor(CENTER_LOCATION_ID, 'east')
).id
export const house: PlotBlueprint = {
    version: 1,
    name: 'Дом',
    width: 4,
    height: 4,
    house: {
        x: 0,
        y: 0,
        width: 4,
        height: 4,
        doorX: 2,
        red: false,
        stone: false,
    },
    pieces: [
        { id: 'cache', kind: 'chest', x: 1, y: 1 },
        { id: 'lock', kind: 'lock', x: 2, y: 3 },
    ],
}
const yard: PlotBlueprint = {
    version: 1,
    name: 'Склад',
    width: 4,
    height: 4,
    pieces: [
        { id: 'cache', kind: 'chest', x: 0, y: 0 },
        { id: 'barrel', kind: 'barrel', x: 3, y: 0 },
    ],
}

let room: GameRoom | undefined
afterEach(() => {
    room?.stop()
    room = undefined
})

function setup(standard: boolean, clock: () => number) {
    if (!standard) {
        return new GameRoom(chestNavigation('construction'), {
            worldClock: clock,
        })
    }
    const maps = new WorldMaps({ seed: 'builder-test' })
    return new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
        worldClock: clock,
    })
}

export function constructionFixture(standard = false) {
    let now = 10_000
    const game = setup(standard, () => now)
    room = game
    // eslint-disable-next-line @typescript-eslint/dot-notation -- Register test characters at their actual spawn in the room simulation.
    const { characters, world, theft } = game['simulationFrame']()
    const { navigation, inventory } = world.get(locationId)
    const { construction } = game
    const area = {
        x: standard ? 22 : 5,
        y: 7,
        locationId,
        blueprint: standard ? house : yard,
    }
    const place = { ...area, type: 'plot_place', requestId: 'place' } as const
    function spawn(id: string, dx: number) {
        const spawnPosition = navigation.tileToWorld({
            x: area.x + dx,
            y: area.y + area.blueprint.height,
        })
        const actor = new GameCharacter({
            id,
            nickname: id,
            archetype: 'human',
            controllerKind: 'network_player',
            spawnPosition,
            locationId,
        })
        characters.set(id, actor)
        return actor
    }
    const planner = spawn('planner', 2)
    const owner = spawn('owner', 1)
    function tick(ms = 50) {
        now += ms
        for (const character of [planner, owner]) {
            advanceCharacter({ character, deltaMs: ms, now, navigation })
        }
        construction.advance(now)
    }
    function until(done: () => boolean) {
        const end = now + 90_000
        while (!done() && now < end) {
            tick()
        }
        expect(done()).toBe(true)
    }
    const view = (actor = planner) => construction.view(actor, now)
    const plot = () => required(view().plots[0])
    const send = (actor: GameCharacter, command: PlotCommand, ok = true) => {
        construction.handle(actor, command, now)
        const result = required(view(actor).construction.feedback)
        expect(result, result.message).toMatchObject({
            requestId: command.requestId,
            ok,
        })
    }
    const site = () => ({ plotId: plot().id, revision: plot().revision })
    const order = () => {
        send(planner, { ...place, targetId: owner.id })
        expect(view().plots).toEqual([])
        expect(view().construction.proposal).toBeUndefined()
        const proposal = required(view(owner).construction.proposal)
        return {
            type: 'plot_answer',
            requestId: 'accept',
            proposalId: proposal.id,
            accept: true,
        } as const
    }
    const deliver = (actor: GameCharacter) => {
        const bill = plot().remaining
        const items = plotMaterials.flatMap((id) =>
            bill[id] !== undefined ? [createItemInstance(id, bill[id])] : []
        )
        expect(addInventoryItems(actor.inventory, items)).toBe(true)
        const message = {
            ...site(),
            type: 'plot_supply',
            requestId: 'supply',
        } as const
        send(actor, message)
        send(actor, message)
        expect(plot().remaining).toEqual({})
        expect(plot().stock).toEqual(bill)
    }
    const action = (actor: GameCharacter) =>
        snapshotProfessionAction(actor, now)
    return {
        game,
        theft,
        now: () => now,
        snapshot: (actor: GameCharacter) =>
            game.snapshot(now, locationId, actor.id),
        navigation,
        inventory,
        planner,
        owner,
        place,
        view,
        plot,
        send,
        site,
        order,
        deliver,
        tick,
        until,
        action,
    }
}
