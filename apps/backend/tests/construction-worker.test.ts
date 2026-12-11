import {
    CENTER_LOCATION_ID,
    type PlotBlueprint,
    worldLocationNeighbor,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { createItemInstance } from '../src/game/inventory'
import { RoomConstruction } from '../src/game/roomConstruction'
import { required } from './containerTestHelpers'
import { WorkerSimulation } from './workerRequestFixture'

it('retains a dangerous construction site, blocks production and requires one finished trial and a return trip', () => {
    const locationId = required(
        worldLocationNeighbor(CENTER_LOCATION_ID, 'north')
    ).id
    const sim = new WorkerSimulation('lumberjack', {
        workerStart: { locationId, position: { x: 88, y: 88 } },
    })
    const { room, worker, adventure, world, characters, requests } = sim
    const construction = new RoomConstruction(
        room,
        world,
        adventure,
        characters
    )
    Object.assign(room, {
        construction,
        social: { exchanges: { isPaused: () => false } },
    })
    const blueprint: PlotBlueprint = {
        version: 1,
        width: 4,
        height: 3,
        name: 'Двор',
        pieces: [
            { id: 'one', kind: 'path', x: 0, y: 0 },
            { id: 'two', kind: 'path', x: 1, y: 0 },
        ],
    }
    construction.handle(
        worker,
        {
            requestId: 'place',
            type: 'plot_place',
            x: 5,
            y: 6,
            locationId,
            blueprint,
        },
        0
    )
    const view = () => construction.view(worker, sim.now)
    expect(view().construction.feedback).toEqual({
        ok: true,
        requestId: 'place',
        message: 'Участок размечен.',
    })
    const plot = required(view().plots[0])
    const site = { revision: 1, plotId: plot.id }
    worker.inventory.push(
        createItemInstance('stone'),
        createItemInstance('stone')
    )
    construction.handle(
        worker,
        { type: 'plot_supply', requestId: 'deliver', ...site },
        0
    )
    expect(construction.nearest(worker)?.sourceId).toBe(plot.id)
    construction.handle(
        worker,
        { type: 'plot_work', requestId: 'start', ...site },
        0
    )
    expect(view().construction.working).toBe(plot.id)
    sim.attack()
    sim.tick()
    construction.advance(sim.now)
    expect(requests.allowsWork(worker.id, 'construction')).toBe(false)
    construction.handle(
        worker,
        { type: 'plot_work', requestId: 'blocked', ...site },
        0
    )
    expect(view().construction.working).toBeUndefined()
    sim.enemy.alive = false
    sim.until(() => requests.list().length === 1)
    sim.accept()
    sim.player.inventory.push(createItemInstance('bone'))
    expect(sim.report()).toBeNull()
    for (let tick = 0; tick < 3500 && sim.current().stage !== 'ready'; tick++) {
        sim.tick()
        construction.advance(sim.now)
    }
    expect(sim.current().stage).toBe('ready')
    expect(worker.locationId).toBe(CENTER_LOCATION_ID)
    expect(view().construction.building).toBe(1)
    expect(construction.nearest(worker)).toBeUndefined()
    expect(
        requests.checkTurnIn(sim.current().id, 'solo:hero', room, sim.now)
    ).toBeNull()
})
