import {
    ABANDONED_FARM_PLOTS,
    authoredMessage,
    CENTER_LOCATION_ID,
    FARM_ACTION_COOLDOWN_MS,
    FARM_GROW_MS,
    FARM_RESTORE_ENERGY,
    FARM_SOW_MS,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import type { GameCharacter } from '../src/game/character'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { workTarget } from '../src/game/workerRequestData'
import { farmWorkAdapter } from '../src/game/workerRequestFarm'
import { required } from './containerTestHelpers'
import { act, advance, farmer, fixture, state } from './farmingFixture'
import { WorkerSimulation } from './workerRequestFixture'

describe('shared abandoned farm', () => {
    const plot = required(ABANDONED_FARM_PLOTS[0])

    it('starts with three overgrown beds and charges only the first player to clear a bed', () => {
        const f = fixture()
        const { service, clock } = f
        const first = farmer('first', plot)
        const second = farmer('second', plot)
        const firstEnergy = first.energy
        const secondEnergy = second.energy
        expect(
            state(service, first).farmPlots.map(({ phase }) => phase)
        ).toEqual(['overgrown', 'overgrown', 'overgrown'])

        expect(act(service, first, plot, 'restore')).toEqual([
            { actorId: first.id, plotId: plot.id, kind: 'farm_restore' },
        ])
        expect(act(service, second, plot, 'restore')).toEqual([])
        first.applyRegen(
            FARM_ACTION_COOLDOWN_MS,
            false,
            true,
            clock.now + FARM_ACTION_COOLDOWN_MS
        )
        clock.now += FARM_ACTION_COOLDOWN_MS
        expect(act(service, first, plot, 'restore')).toEqual([])
        expect(first.energy).toBe(firstEnergy - FARM_RESTORE_ENERGY)
        expect(second.energy).toBe(secondEnergy)
        expect(first.inventory).toEqual([])
        expect(first.progression.farmPractice).toBeUndefined()
        expect(
            first.progression.constellations.lifeEnergy.recentSpends
        ).toEqual([])
        expect(
            state(service, second).farmPlots.map(({ phase }) => phase)
        ).toEqual(['bare', 'overgrown', 'overgrown'])

        second.inventory.push(createItemInstance('wheat_seed'))
        act(service, second, plot, 'sow')
        expect(advance(f, FARM_SOW_MS)).toEqual([
            { actorId: second.id, plotId: plot.id, kind: 'farm_sow' },
        ])
        clock.now += FARM_GROW_MS
        expect(act(service, first, plot, 'harvest')).toEqual([
            {
                actorId: first.id,
                plotId: plot.id,
                kind: 'farm_harvest',
                amount: 3,
            },
        ])
    })

    it('requires clearing before sowing or harvesting and leaves the plot intact on an energy or visibility refusal', () => {
        const { service, navigation, clock } = fixture()
        const actor = farmer('restorer', plot)
        actor.inventory.push(createItemInstance('wheat_seed'))
        for (const action of ['sow', 'harvest'] as const) {
            expect(act(service, actor, plot, action)).toEqual([])
            expect(state(service, actor).noticeMessage).toEqual(
                authoredMessage('farm.restoreRequired')
            )
        }
        actor.energy = FARM_RESTORE_ENERGY - 1
        expect(act(service, actor, plot, 'restore')).toEqual([])
        expect(state(service, actor).noticeMessage).toEqual(
            authoredMessage('farm.restoreEnergy', {
                energy: FARM_RESTORE_ENERGY,
            })
        )
        expect(actor.energy).toBe(FARM_RESTORE_ENERGY - 1)

        actor.energy = FARM_RESTORE_ENERGY
        const visibility = vi
            .spyOn(navigation, 'hasLineOfSight')
            .mockReturnValue(false)
        const message = {
            type: 'farm_action',
            plotId: plot.id,
            action: 'restore',
        } as const
        expect(
            service.handleResult(actor, message, [actor], navigation, clock.now)
                .accepted
        ).toBe(false)
        expect(actor.energy).toBe(FARM_RESTORE_ENERGY)
        expect(countInventoryItem(actor.inventory, 'wheat_seed')).toBe(1)
        expect(state(service, actor).farmPlots[0]?.phase).toBe('overgrown')

        visibility.mockRestore()
        actor.position.x += 48
        expect(
            service.handleResult(actor, message, [actor], navigation, clock.now)
                .accepted
        ).toBe(true)
        expect(actor.energy).toBe(0)
    })
})

it('does not use restored western beds for a municipal worksite check', () => {
    const test = new WorkerSimulation('farmer')
    const plot = required(ABANDONED_FARM_PLOTS[0])
    const restorer = farmer('western-restorer', plot)
    expect(act(test.adventure, restorer, plot, 'restore')).toHaveLength(1)

    const { worker, room, now } = test
    worker.locationId = plot.locationId
    worker.position = { ...plot.position }
    expect(farmWorkAdapter.findTarget(worker, room, now)).toBeUndefined()

    const perform = vi.fn()
    expect(
        farmWorkAdapter.advance(
            worker,
            room,
            workTarget('farm', plot),
            now,
            perform
        )
    ).toMatchObject({ done: false })
    expect(perform).not.toHaveBeenCalled()
})

it.each([
    [
        'dead',
        (actor: GameCharacter) => {
            actor.alive = false
        },
    ],
    [
        'offline',
        (actor: GameCharacter) => {
            actor.tags.add('offline')
        },
    ],
    [
        'beyond reach',
        (actor: GameCharacter) => {
            actor.position.x += 49
        },
    ],
    [
        'in another location',
        (actor: GameCharacter) => {
            actor.locationId = CENTER_LOCATION_ID
        },
    ],
] as const)(
    'does not clear a plot for a character who is %s',
    (_, markUnavailable) => {
        const { service, clock } = fixture()
        const plot = required(ABANDONED_FARM_PLOTS[0])
        const actor = farmer('unavailable', plot)
        const energy = actor.energy
        markUnavailable(actor)

        expect(act(service, actor, plot, 'restore')).toEqual([])
        expect(actor.energy).toBe(energy)
        expect(service.farmSnapshot(plot.locationId, clock.now)[0]?.phase).toBe(
            'overgrown'
        )
    }
)

it('takes only the intended clearing action and plot from the wire', () => {
    const message = {
        type: 'farm_action',
        action: 'restore',
        plotId: required(ABANDONED_FARM_PLOTS[0]).id,
    }
    expect(
        parseClientMessage(
            JSON.stringify({ ...message, actorId: 'other', energy: 0 })
        )
    ).toEqual({ message })
})
