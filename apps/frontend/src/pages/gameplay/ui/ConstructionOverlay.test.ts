import {
    type PlotBlueprint,
    type PlotCommand,
    plotError,
    type PlotPlacement,
    type PlotSnapshot,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { atlasFixture } from '@/game/testing/cartographyFixtures'
import { characterFixture, worldFixture } from '@/game/testing/characterFixture'
import { nearbyInteractionTarget } from '@/game/ui/nearbyInteractionActions'
import { doorActions, markerPlot, withDoorReceipt } from '@/game/ui/plotActions'
import { selectableWorldTargets } from '@/game/ui/worldTargetSelection'
import { gameLocale, setGameLocale } from '@/shared/lib/i18n'

import { decodePlan, hut, loadLibrary, paint, savePlan } from '../model/plotEditor'
import ConstructionOverlay from './ConstructionOverlay.vue'
import PlotEditor from './PlotEditor.vue'
import PlotPlacementView from './PlotPlacement.vue'

vi.mock('@/game/runtime/plotPreview', () => ({ drawPlotPreview: vi.fn<() => void>() }))
afterEach(() => {
    vi.useRealTimers()
    localStorage.removeItem('ratata.blueprints.v1')
})

function setup() {
    const player = characterFixture('Builder', {
        position: { x: 120, y: 120 },
        inventory: [{ itemId: 'wood', instanceId: 'board' }],
    })
    const location = atlasFixture().snapshot.location!
    const site: PlotSnapshot = {
        id: 'hut',
        locationId: location.id,
        revision: 3,
        blueprint: hut(),
        built: [],
        x: 4,
        y: 3,
        marker: { x: 120, y: 136 },
        canEdit: true,
        canWork: false,
        complete: false,
        level: 0,
        stock: {},
        remaining: { wood: 3 },
        plannerName: 'Мира',
        paused: false,
    }
    const snapshot: WorldSnapshot = {
        ...worldFixture([player]),
        location,
        plots: [site],
        construction: { plannerLevel: 0, builderLevel: 0, building: 0, planning: 0 },
    }
    const game = {
        releaseUiControls: vi.fn<() => void>(),
        cancelChat: vi.fn<() => void>(),
        isInteractionVisible: () => true,
        planting: { set: vi.fn<() => void>(), previewPlot: vi.fn<() => void>() },
    }
    return { player, site, snapshot, game, location }
}

it('retains piece identity when moving and sanitizes library data before reuse', () => {
    const plan = hut()
    expect(plotError(plan)).toBeUndefined()
    expect(paint(plan, { x: 5, y: 5 }, 'table', '')).toBe(plan)
    const next = paint(plan, { x: 3, y: 3 }, 'move', '', 'chest')
    expect(next.pieces.find(({ id }) => id === 'chest')).toMatchObject({ x: 3, y: 3 })
    expect(paint(next, { x: 1, y: 2 }, 'erase', '').pieces.some(({ id }) => id === 'bed')).toBe(
        false
    )
    expect(decodePlan({ ...plan, version: 2 })).toBeUndefined()
    expect(decodePlan({ ...plan, canEdit: true, stock: { wood: 1000 } })).toEqual(plan)
    expect(
        decodePlan({ ...plan, pieces: [{ id: 'a', kind: 'unsafe', x: 1, y: 2 }] })
    ).toBeUndefined()
    savePlan(plan)
    savePlan(next)
    expect(loadLibrary()).toEqual([next])
})

it('edits the actual 6×6 plan, gates oversized plans and retains unsaved edits on undo', async () => {
    const view = mount(PlotEditor, { props: { plannerLevel: 0 }, attachTo: document.body })
    try {
        const name = view.get('input[type="text"]')
        expect(view.findAll('.drawing [data-input-icon^="Arrow"]')).toHaveLength(4)
        expect(view.find('.drawing [data-input-icon="F"]').exists()).toBe(true)
        expect(name.element).toHaveProperty('value', 'Изба')
        const width = view.findAll('select')[0]!
        expect(width.element.value).toBe('6')
        await name.setValue('Лесной дом')
        await width.setValue('7')
        expect(view.text()).toContain('42 клеток')
        const choose = view.findAll('button').find((button) => button.text() === 'Выбрать место')!
        expect(choose.element.disabled).toBe(true)
        await view
            .findAll('button')
            .find((button) => button.text() === 'Отменить правку')!
            .trigger('click')
        expect(width.element.value).toBe('6')
        await view.get('[aria-label^="Клетка 4, 4"]').trigger('click')
        await choose.trigger('click')
        const plan = view.emitted<[PlotBlueprint]>('submit')![0]![0]
        expect(plan.name).toBe('Лесной дом')
        expect(plan.pieces.at(-1)).toMatchObject({ kind: 'chest', x: 3, y: 3 })
    } finally {
        view.unmount()
    }
})

it('ignores stale checks and held F, highlights blocked cells, and sends one validated placement', async () => {
    vi.useFakeTimers()
    const previousLocale = gameLocale.value
    setGameLocale('ru')
    const { game, location, player } = setup()
    const commands: PlotPlacement[] = []
    const view = mount(PlotPlacementView, {
        props: {
            game,
            location,
            playerPosition: player.position,
            plan: hut(),
            target: 'client',
            onCommand: (message) => commands.push(message),
        },
        attachTo: document.body,
    })
    const press = (code: string, repeat = false) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { code, repeat }))
    try {
        vi.advanceTimersByTime(180)
        const first = commands[0]!
        expect(view.findAll('small [data-input-icon^="Arrow"]')).toHaveLength(4)
        expect(view.find('button [data-input-icon="F"]').exists()).toBe(true)
        expect(first).toMatchObject({ type: 'plot_preview', x: 4, y: 1, targetId: 'client' })
        press('ArrowRight')
        vi.advanceTimersByTime(180)
        await view.setProps({ feedback: { requestId: first.requestId, ok: true, message: 'OK' } })
        press('KeyF')
        expect(commands).toHaveLength(2)
        await view.setProps({
            feedback: {
                requestId: commands[1]!.requestId,
                ok: false,
                message: 'Участок заходит на дорогу.',
                blocked: [{ x: 1, y: 1 }],
            },
        })
        expect(view.get('[role="status"]').text()).toBe('Участок заходит на дорогу.')
        setGameLocale('en')
        await nextTick()
        expect(view.get('[role="status"]').text()).toBe('The plot extends onto a road.')
        expect(view.findAll('small [data-input-icon^="Arrow"]')).toHaveLength(4)
        expect(view.findAll('[data-input-icon="F"]')).toHaveLength(2)
        setGameLocale('ru')
        expect(game.planting.previewPlot).toHaveBeenLastCalledWith(
            expect.objectContaining({ valid: false, blocked: [{ x: 6, y: 2 }] })
        )
        press('ArrowLeft')
        vi.advanceTimersByTime(180)
        await view.setProps({
            feedback: { requestId: commands[2]!.requestId, ok: true, message: 'OK' },
        })
        press('KeyF', true)
        expect(commands).toHaveLength(3)
        press('KeyF')
        press('KeyF')
        expect(commands).toHaveLength(4)
        expect(commands[3]).toMatchObject({ type: 'plot_place', targetId: 'client', x: 4, y: 1 })
        expect(view.emitted('close')).toBeUndefined()
        await view.setProps({
            feedback: { requestId: commands[3]!.requestId, ok: true, message: 'OK' },
        })
        expect(view.emitted('close')).toHaveLength(1)
    } finally {
        setGameLocale(previousLocale)
        view.unmount()
    }
    expect(game.planting.set).toHaveBeenLastCalledWith()
})

it('uses one marker for Tab, F, private supply and work, and revokes a lost selection', async () => {
    const { player, site, snapshot, game } = setup()
    const target = selectableWorldTargets(snapshot, player, {
        tileSize: 16,
        isVisible: () => true,
    })[0]!
    const nearby = nearbyInteractionTarget(snapshot, player, [], () => true, target.key)
    expect(nearby?.key).toBe(target.key)
    const command = nearby!.actions[0]!.command
    expect(markerPlot(snapshot, command)?.id).toBe(site.id)
    const view = mount(ConstructionOverlay, {
        props: { player, snapshot, game, characters: [player] },
    })
    try {
        view.vm.useMarker(site)
        await view.vm.$nextTick()
        expect(view.find('.automation-muted [data-input-icon="F"]').exists()).toBe(true)
        await view
            .findAll('button')
            .find((button) => button.text() === 'Внести материалы')!
            .trigger('click')
        expect(view.emitted<[PlotCommand]>('command')?.[0]?.[0]).toMatchObject({
            type: 'plot_supply',
            plotId: 'hut',
            revision: 3,
        })
        await view.setProps({ snapshot: { ...snapshot, plots: [] } })
        expect(view.find('[role="dialog"]').exists()).toBe(false)
        view.vm.useMarker({ ...site, canWork: true })
        expect(view.emitted('command')).toHaveLength(1)
        await view.setProps({ snapshot: { ...snapshot, plots: [{ ...site, canWork: true }] } })
        view.vm.useMarker(site)
        expect(view.emitted<[PlotCommand]>('command')?.at(-1)?.[0]).toMatchObject({
            type: 'plot_work',
            plotId: 'hut',
            revision: 3,
        })
    } finally {
        view.unmount()
    }
})

it('offers the matching lock actions and issues copy receipts at dispatch only', () => {
    const lock = { inside: false, hasDeed: true, hasKey: false, issued: false, plotId: 'hut' }
    const entry = { plot: true as const, state: 'closed' as const, lock }
    expect(doorActions('door', entry).map((action) => action.label)).toContain(
        'Получить первый ключ по грамоте'
    )
    const held = doorActions('door', { ...entry, lock: { ...lock, issued: true, hasKey: true } })
    expect(held.map((action) => action.label)).toContain('Запереть дверь')
    const copy = held.at(-1)!.command
    expect(copy).not.toHaveProperty('requestId')
    expect(withDoorReceipt(copy)).not.toEqual(withDoorReceipt(copy))
    const inside = doorActions('door', {
        ...entry,
        state: 'locked',
        lock: { ...lock, issued: true, inside: true },
    })
    expect(inside.map((action) => action.label)).toEqual([
        'Отпереть дверь',
        'Сменить замок · 1 железо',
    ])
})

it('shows only a live order, requires an explicit answer and consumes confirmation once', async () => {
    const { player, game, snapshot } = setup()
    const proposal = {
        id: 'offer',
        plannerName: 'Мира',
        blueprint: hut(),
        x: 3,
        y: 5,
        expiresAt: snapshot.serverTime + 20_000,
    }
    const view = mount(ConstructionOverlay, {
        props: {
            game,
            player,
            characters: [player],
            blocked: true,
            snapshot: { ...snapshot, construction: { ...snapshot.construction!, proposal } },
        },
    })
    try {
        expect(view.find('[role=dialog]').exists()).toBe(false)
        await view.setProps({ blocked: false })
        expect(view.text()).toContain('Мира')
        expect(view.emitted('command')).toBeUndefined()
        const accept = view.findAll('button').find((b) => b.text() === 'Принять участок')!
        await accept.trigger('click')
        await accept.trigger('click')
        expect(view.emitted('command')).toHaveLength(1)
        expect(view.emitted<[PlotCommand]>('command')?.[0]?.[0]).toMatchObject({
            type: 'plot_answer',
            proposalId: proposal.id,
            accept: true,
        })
        await view.setProps({ snapshot })
        expect(view.find('[role=dialog]').exists()).toBe(false)
    } finally {
        view.unmount()
    }
})

it('lets an active builder stop after walking out of marker range', async () => {
    const { player, game, snapshot, site } = setup()
    const view = mount(ConstructionOverlay, {
        props: {
            game,
            player: { ...player, position: { x: 510, y: 530 } },
            characters: [player],
            snapshot: {
                ...snapshot,
                construction: { ...snapshot.construction!, working: site.id },
            },
        },
    })
    try {
        await view.get('button').trigger('click', { pointerType: 'mouse' })
        expect(view.emitted<[PlotCommand]>('command')?.[0]?.[0]).toMatchObject({
            type: 'plot_stop',
            plotId: site.id,
            revision: 3,
        })
    } finally {
        view.unmount()
    }
})

it('updates a sign on the same tile without replacing its world object', () => {
    const point = { x: 5, y: 4 }
    const plan = paint(hut(), point, 'sign', 'Огород')
    const revised = paint(plan, point, 'sign', '  Добро пожаловать! ')
    expect(revised.pieces).toHaveLength(plan.pieces.length)
    expect(revised.pieces.at(-1)).toEqual({ ...plan.pieces.at(-1), text: 'Добро пожаловать!' })
    expect(plan.pieces.at(-1)?.text).toBe('Огород')
})

it('loads the actual city chapel as ordinary editable geometry without trusted service data', async () => {
    const view = mount(PlotEditor, { props: { plannerLevel: 5 } })
    try {
        const library = view.get('details')
        const select = library.get('select')
        const options = select.findAll('option')
        expect(options).toHaveLength(11)
        const chapel = options.find((option) => option.text().includes('Часовня'))!
        await select.setValue(chapel.element.value)
        await library
            .findAll('button')
            .find((button) => button.text() === 'Загрузить')!
            .trigger('click')
        await view
            .findAll('button')
            .find((button) => button.text() === 'Выбрать место')!
            .trigger('click')
        const loaded = view.emitted<[PlotBlueprint]>('submit')![0]![0]
        expect(loaded).toMatchObject({ width: 20, height: 15, name: 'Часовня памяти' })
        expect(loaded.pieces.map(({ kind }) => kind)).toEqual(
            expect.arrayContaining(['headstone', 'fence', 'path'])
        )
        expect(loaded).not.toHaveProperty('service')
        expect(loaded).not.toHaveProperty('chapel')
        expect(plotError(loaded)).toBeUndefined()
    } finally {
        view.unmount()
    }
})
