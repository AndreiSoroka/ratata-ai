import {
    compilePlot,
    INVENTORY_CAPACITY,
    plotCost,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { recordConstruction } from '../src/game/constructionPractice'
import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
} from '../src/game/inventory'
import {
    constructionFixture as fixture,
    house,
    yard,
} from './constructionFixture'
import { required } from './containerTestHelpers'

it('finishes a commissioned locked house on a standard generated map by walking through its entrance', () => {
    const f = fixture({ standard: true })
    const { planner, owner, view, plot, send, site } = f
    send(planner, { ...f.place, type: 'plot_preview', requestId: 'preview' })
    expect(view().plots).toEqual([])
    const answer = f.order()
    send(planner, answer, false)
    send(owner, answer)
    send(owner, answer)
    expect(view().plots).toHaveLength(1)
    expect(plot().canEdit).toBe(false)
    expect(view(owner).plots[0]?.canEdit).toBe(true)
    expect(owner.inventory).toHaveLength(1)
    expect(owner.inventory[0]).toMatchObject({
        itemId: 'plot_deed',
        plotId: plot().id,
    })
    expect(plot().remaining).toEqual(plotCost(compilePlot(house)))
    send(planner, { ...site(), type: 'plot_work', requestId: 'empty' }, false)
    expect(view().construction.feedback?.workBlock).toEqual({
        reason: 'materials',
        piece: 'foundation',
        missing: { stone: 2 },
    })
    f.deliver(planner)
    expect(planner.inventory).toEqual([])
    send(owner, { ...site(), type: 'plot_work', requestId: 'start' })
    expect(owner.hasPath()).toBe(true)
    f.until(() => f.action(owner) !== undefined)
    expect(owner.position).not.toEqual(owner.spawnPosition)
    expect(f.action(owner)?.kind).toBe('building')
    expect(plot().built).toEqual([])
    f.until(() => view(owner).construction.working === undefined)
    expect(plot()).toMatchObject({ complete: true, stock: {}, remaining: {} })
    expect(
        plot()
            .built.map((p) => p.id)
            .sort()
    ).toEqual(
        compilePlot(house)
            .map((p) => p.id)
            .sort()
    )
    expect(view().construction).toMatchObject({ planning: 2, building: 0 })
    expect(view(owner).construction).toMatchObject({
        planning: 0,
        building: compilePlot(house).length,
    })
    expect(f.navigation.grid.buildings?.some((b) => b.id === plot().id)).toBe(
        true
    )
    expect(
        f.inventory.snapshotChests(0).some((c) => c.id === plot().id + ':cache')
    ).toBe(true)
    const door = f.navigation.doorAt(
        f.navigation.tileToWorld({ x: plot().x + 2, y: plot().y + 3 })
    )
    expect(door).toMatchObject({ hasOpened: true, lock: { plotId: plot().id } })
    expect(countInventoryItem(owner.inventory, 'door_key')).toBe(0)
})

it('delays recovery from the moment a completed piece is charged', () => {
    const f = fixture({
        blueprint: { ...yard, pieces: [required(yard.pieces[0])] },
    })
    const { planner, send } = f
    send(planner, f.place)
    f.deliver(planner)
    const energy = planner.energy
    send(planner, { ...f.site(), type: 'plot_work', requestId: 'work' })
    f.until(() => f.plot().complete)
    expect(planner.energy).toBe(energy - 4)
    f.tick(1000)
    expect(planner.energy).toBe(energy - 4)
    f.tick(100)
    expect(planner.energy).toBeCloseTo(energy - 4 + 0.6)
})

it('reserves separate jobs for two workers and accounts for every delivered item and skill credit once', () => {
    const f = fixture()
    const { planner, owner, view, plot, send, site } = f
    send(planner, f.place)
    send(planner, f.place)
    expect(view().plots).toHaveLength(1)
    f.deliver(owner)
    const work = { ...site(), type: 'plot_work', requestId: 'work' } as const
    send(planner, work)
    send(owner, work)
    expect(view(planner).construction.working).toBe(plot().id)
    expect(view(owner).construction.working).toBe(plot().id)
    f.until(() => plot().complete)
    expect(plot().built).toHaveLength(2)
    expect(plot().stock).toEqual({})
    expect(view().construction).toMatchObject({ planning: 1, building: 1 })
    expect(view(owner).construction).toMatchObject({ planning: 0, building: 1 })
    expect(owner.position).not.toEqual(owner.spawnPosition)
    expect(planner.position).not.toEqual(planner.spawnPosition)
    send(owner, work)
    send(owner, { ...work, requestId: 'again' }, false)
    expect(view(owner).construction.building).toBe(1)
})

it('reports occupied space, blocked access and a claimed piece separately', () => {
    const piece = required(yard.pieces[0])
    const f = fixture({ blueprint: { ...yard, pieces: [piece] } })
    const { planner, owner, place, send, site, plot, view, navigation } = f
    send(planner, place)
    f.deliver(planner)
    const work = { ...site(), type: 'plot_work' } as const
    const x = plot().x + piece.x
    const y = plot().y + piece.y

    owner.position = navigation.tileToWorld({ x, y })
    send(planner, { ...work, requestId: 'occupied' }, false)
    expect(view().construction.feedback?.workBlock).toEqual({
        reason: 'occupied',
        piece: 'chest',
    })

    owner.position = owner.spawnPosition
    const width = navigation.grid.width
    const approach = [
        y * width + x - 1,
        y * width + x + 1,
        (y - 1) * width + x,
        (y + 1) * width + x,
    ]
    for (const index of approach) {
        navigation.setPlotObstacle(index, true)
    }
    send(planner, { ...work, requestId: 'no-path' }, false)
    expect(view().construction.feedback?.workBlock).toEqual({
        reason: 'approach',
        piece: 'chest',
    })

    for (const index of approach) {
        navigation.setPlotObstacle(index, false)
    }
    send(planner, { ...work, requestId: 'clear' })
    send(owner, { ...work, requestId: 'already-claimed' }, false)
    expect(view(owner).construction.feedback?.message).toBe(
        'Все доступные детали уже строят.'
    )
    expect(plot().stock).toEqual({ wood: 2 })
})

it('reports the shortfall for the next piece when automatic construction stops', () => {
    const f = fixture()
    const { planner, place, owner, send, plot, site, view } = f
    send(planner, place)
    expect(
        addInventoryItems(owner.inventory, [createItemInstance('wood', 3)])
    ).toBe(true)
    send(owner, { ...site(), type: 'plot_supply', requestId: 'partial' })
    send(owner, { ...site(), type: 'plot_work', requestId: 'start' })
    f.until(() => plot().built.length === 1)
    expect(view(owner).construction.working).toBeUndefined()
    expect(view(owner).construction.feedback).toMatchObject({
        ok: false,
        workBlock: {
            reason: 'materials',
            piece: 'barrel',
            missing: { wood: 1 },
        },
    })
    expect(view(owner).construction.feedback?.requestId).not.toBe('start')
    expect(view(owner).construction.feedback?.message).toContain(
        'Древесина × 1'
    )
    expect(plot().stock).toEqual({ wood: 1 })
})

it('requires current consent and free space for the deed, including after a failed or replayed answer', () => {
    const f = fixture()
    const { planner, owner, view, send, place } = f
    const declined = f.order()
    send(owner, { ...declined, accept: false })
    send(owner, { ...declined, requestId: 'reverse' }, false)
    send(planner, { ...place, requestId: 'another', targetId: owner.id })
    const next = required(view(owner).construction.proposal)
    f.tick(60000)
    expect(view(owner).construction.proposal).toBeUndefined()
    send(
        owner,
        { ...declined, proposalId: next.id, requestId: 'expired' },
        false
    )
    expect(
        addInventoryItems(owner.inventory, [
            createItemInstance('wood', INVENTORY_CAPACITY),
        ])
    ).toBe(true)
    send(planner, { ...place, requestId: 'third', targetId: owner.id })
    const last = required(view(owner).construction.proposal)
    send(owner, { ...declined, proposalId: last.id, requestId: 'full' }, false)
    expect(view().plots).toEqual([])
    expect(countInventoryItem(owner.inventory, 'plot_deed')).toBe(0)
    expect(view().construction.planning).toBe(0)
})

it('stops a walk, an interrupted operation and a lost connection without spending the reserved materials', () => {
    const f = fixture()
    const { planner, owner, view, plot, send, site } = f
    send(planner, f.place)
    f.deliver(owner)
    const cost = plot().stock
    const start = { ...site(), type: 'plot_work', requestId: 'walk' } as const
    send(owner, start)
    expect(owner.hasPath()).toBe(true)
    send(owner, { ...site(), type: 'plot_stop', requestId: 'stop' })
    expect(owner.hasPath()).toBe(false)
    send(owner, { ...start, requestId: 'at-site' })
    f.until(() => f.action(owner) !== undefined)
    owner.applyDamage(1, required(f.action(owner)).startedAt + 1)
    f.tick()
    expect(f.action(owner)).toBeUndefined()
    expect(view(owner).construction.working).toBeUndefined()
    send(planner, start)
    f.until(() => f.action(planner) !== undefined)
    planner.connected = false
    f.tick()
    expect(view().construction.working).toBeUndefined()
    expect(f.action(planner)).toBeUndefined()
    f.tick(5000)
    expect(plot().built).toEqual([])
    expect(plot().stock).toEqual(cost)
    expect(view(owner).construction.building).toBe(0)
    expect(view().construction.building).toBe(0)
})

it('returns actual unspent stock to the bearer once, invalidates stale work and releases an empty claim', () => {
    const f = fixture()
    const { planner, owner, view, plot, send, site } = f
    send(planner, f.place)
    f.deliver(owner)
    const previous = site()
    send(
        owner,
        { ...previous, type: 'plot_cancel', requestId: 'cancel' },
        false
    )
    send(planner, { ...previous, type: 'plot_cancel', requestId: 'cancel' })
    expect(plot().paused).toBe(true)
    send(owner, { ...previous, type: 'plot_work', requestId: 'stale' }, false)
    const refund = {
        ...site(),
        type: 'plot_refund',
        requestId: 'refund',
    } as const
    send(owner, refund, false)
    send(planner, refund)
    send(planner, refund)
    expect(countInventoryItem(planner.inventory, 'wood')).toBe(4)
    expect(countInventoryItem(planner.inventory, 'plot_deed')).toBe(0)
    expect(view().plots).toEqual([])
    send(planner, { ...f.place, requestId: 'reclaim' })
    expect(plot().id).not.toBe(previous.plotId)
    expect(plot().stock).toEqual({})
})

it('releases a waiting fixture when the same planner earns a milestone at a different site', () => {
    const f = fixture({
        blueprint: {
            ...yard,
            pieces: [{ id: 'kiln', kind: 'oven', x: 1, y: 1 }],
        },
    })
    const { planner, owner, place, send, view, site, plot } = f
    // Two previous commissions leave the planner one milestone short of ovens.
    for (const id of ['one', 'two']) {
        recordConstruction(planner, planner, new Set(), {
            id,
            kind: 'roof',
            x: 0,
            y: 0,
        })
    }
    send(planner, place)
    f.deliver(owner)
    expect(plot()).toMatchObject({ canWork: false, complete: false, level: 1 })
    send(owner, { ...site(), type: 'plot_work', requestId: 'locked' }, false)
    expect(view(owner).construction.feedback?.workBlock).toEqual({
        reason: 'plannerLevel',
        piece: 'oven',
        requiredLevel: 2,
    })
    send(planner, {
        type: 'plot_place',
        ...f.nearbySite({
            ...yard,
            width: 3,
            height: 3,
            pieces: [{ id: 'chest', kind: 'chest', x: 1, y: 1 }],
        }),
        requestId: 'next',
    })
    const next = required(view().plots[1])
    const ref = { revision: next.revision, plotId: next.id }
    planner.inventory.push(
        createItemInstance('wood'),
        createItemInstance('wood')
    )
    send(planner, { ...ref, type: 'plot_supply', requestId: 'next-delivery' })
    send(planner, { ...ref, type: 'plot_work', requestId: 'build-next' })
    f.until(() => view().construction.working === undefined)
    expect(plot()).toMatchObject({
        canWork: true,
        level: 2,
        stock: { wood: 2, stone: 5 },
    })
    send(owner, { ...site(), type: 'plot_work', requestId: 'unlocked' })
    f.until(() => plot().complete)
    expect(view(owner).construction.building).toBe(1)
    expect(plot().stock).toEqual({})
})

it('explains why land that passed preview can no longer be marked', () => {
    const { planner, place, send, view, navigation } = fixture()
    send(planner, { ...place, type: 'plot_preview', requestId: 'preview' })
    navigation.grid.roads = new Set([place.y * navigation.grid.width + place.x])

    send(planner, place, false)
    expect(view().construction.feedback).toMatchObject({
        message: 'Участок заходит на дорогу.',
        blocked: [{ x: 0, y: 0 }],
    })
    expect(view().plots).toEqual([])
    expect(countInventoryItem(planner.inventory, 'plot_deed')).toBe(0)
})

it('rejects stale geography, lost life and work beyond reach before a single material is charged', () => {
    const f = fixture()
    const { planner, owner, place, send, site, plot, view } = f
    send(planner, place)
    send(planner, { ...place, requestId: 'overlap' }, false)
    expect(view().construction.feedback?.message).toBe(
        'Участок пересекает соседний участок.'
    )
    expect(view().plots).toHaveLength(1)
    f.deliver(owner)
    const work = { ...site(), type: 'plot_work' } as const
    owner.energy = 0
    send(owner, { ...work, requestId: 'tired' }, false)
    send(planner, { ...work, requestId: 'start' })
    f.until(() => f.action(planner) !== undefined)
    planner.alive = false
    f.tick(2500)
    expect(view().construction.working).toBeUndefined()
    expect(plot().stock).toEqual({ wood: 4 })
    expect(plot().built).toEqual([])
    owner.locationId = 'another-location'
    send(owner, { ...work, requestId: 'remote' }, false)
    expect(view(owner).plots).toEqual([])
})
