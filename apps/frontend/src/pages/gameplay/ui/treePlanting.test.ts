import {
    type ClientMessage,
    freezeSnapshot,
    type PlantTreePreview,
    type Vector2,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'

import type { RatataGame } from '@/game/runtime/ratataGame'
import { characterFixture, worldFixture } from '@/game/testing/characterFixture'

import ActionHotbar from './ActionHotbar.vue'
import TreePlanting from './TreePlanting.vue'

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})
it.each([0, 1, 2, 3])(
    'keeps a sapling binding in slot %i after the last real item is spent',
    async (slot) => {
        const player = characterFixture('planter', {
            inventory: [{ instanceId: 'seed', itemId: 'sapling' }],
        })
        const wrapper = mount(ActionHotbar, {
            props: { player, characters: [player], blocked: false },
        })
        try {
            wrapper.vm.assignItem(slot, 'sapling')
            await wrapper.vm.$nextTick()
            wrapper.vm.activate(slot)
            expect(wrapper.emitted('plant')).toHaveLength(1)
            expect(wrapper.emitted<[ClientMessage]>('command')).toBeUndefined()
            await wrapper.setProps({ player: { ...player, inventory: [] } })
            expect(wrapper.findAll('.hotbar-slot')[slot]!.text()).toContain('0')
            wrapper.vm.activate(slot)
            expect(wrapper.emitted('plant')).toHaveLength(2)
            expect(wrapper.findAll('.hotbar-slot')[slot]!.attributes('aria-label')).toContain(
                'Посадить дерево'
            )
        } finally {
            wrapper.unmount()
        }
    }
)
function setup(frozen = false) {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    let receive: ((answer: PlantTreePreview) => void) | undefined
    let pick: ((point: Vector2) => void) | undefined
    const setPlanting = vi.fn<(handler?: (point: Vector2) => void) => void>((handler) => {
        pick = handler
    })
    const previewPlanting = vi.fn<() => void>()
    const game = {
        planting: {
            set: setPlanting,
            preview: previewPlanting,
            subscribe: (listener: typeof receive) => {
                receive = listener
                return () => {
                    receive = undefined
                }
            },
        },
        projectPosition: () => undefined,
    } as unknown as RatataGame
    const player = characterFixture('planter', {
        inventory: [{ instanceId: 'seed', itemId: 'sapling' }],
    })
    if (frozen) freezeSnapshot(worldFixture([player]))
    const onCommand = vi.fn<(message: ClientMessage) => void>()
    const wrapper = mount(TreePlanting, {
        attachTo: document.body,
        props: {
            game,
            player,
            location: { id: 'map-2-2', map: { tileWidth: 16, tileHeight: 16 } },
            onCommand,
        },
    })
    const latest = () =>
        wrapper
            .emitted<[ClientMessage]>('command')!
            .flat()
            .filter((command) => command.type === 'plant_tree_preview')
            .at(-1)!
    const answer = (requestId?: string) => {
        const command = latest()
        if (command.type !== 'plant_tree_preview') throw new Error('No preview request')
        receive?.({
            type: 'plant_tree_preview',
            requestId: requestId ?? command.requestId,
            locationId: 'map-2-2',
            position: command.position,
            bounds: { x: 10, y: 10, width: 32, height: 16 },
            available: true,
        })
    }
    return {
        wrapper,
        player,
        onCommand,
        setPlanting,
        previewPlanting,
        latest,
        answer,
        pick: (point: Vector2) => pick?.(point),
    }
}
it('does not move or cancel planting while a panel owns the key event', async () => {
    const f = setup()
    const panel = document.createElement('aside')
    panel.setAttribute('data-game-input-owner', '')
    document.body.append(panel)
    try {
        f.answer()
        await f.wrapper.vm.$nextTick()
        const before = f.latest()
        for (const code of ['ArrowRight', 'KeyW', 'KeyF'])
            panel.dispatchEvent(
                new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true })
            )
        expect(f.latest()).toEqual(before)
        expect(f.wrapper.emitted('close')).toBeUndefined()
    } finally {
        panel.remove()
        f.wrapper.unmount()
    }
})
it('confirms planting with a fresh physical F, keeping E and held repeats inactive', async () => {
    const { wrapper, answer } = setup()
    try {
        answer()
        await wrapper.vm.$nextTick()
        expect(wrapper.text()).toContain('Свободный участок · 5 EN')
        expect(wrapper.get('button').text()).toBe('Посадить · F / Enter')
        expect(
            wrapper
                .findAll('button [data-input-icon]')
                .map((key) => key.attributes('data-input-icon'))
        ).toEqual(['F', 'Enter', 'Esc'])
        expect(wrapper.findAll('small [data-input-icon^="Arrow"]')).toHaveLength(4)
        const plantCommands = () =>
            wrapper
                .emitted<[ClientMessage]>('command')!
                .flat()
                .filter((command) => command.type === 'auto_action')
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'у' }))
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'а', repeat: true }))
        expect(plantCommands()).toHaveLength(0)
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'а' }))
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'а' }))
        expect(plantCommands()).toHaveLength(1)
    } finally {
        wrapper.unmount()
    }
})
it('shows the effective planting cost from the private resource hint', async () => {
    const { wrapper, player, answer } = setup()
    try {
        answer()
        await wrapper.setProps({
            player: {
                ...player,
                resourceChecks: { ...player.resourceChecks!, plantEnergyCost: 4.5 },
            },
        })
        expect(wrapper.text()).toContain('Свободный участок · 4.5 EN')
    } finally {
        wrapper.unmount()
    }
})
it('ignores stale replies, throttles selection, and submits exactly one pinned intention', async () => {
    const { wrapper, latest, answer, pick, previewPlanting, onCommand } = setup()
    try {
        const initial = latest()
        if (initial.type !== 'plant_tree_preview') throw new Error('No initial request')
        pick({ x: 200, y: 200 })
        pick({ x: 216, y: 200 })
        answer(initial.requestId)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('button').attributes('data-available')).toBe('false')
        await vi.advanceTimersByTimeAsync(110)
        expect(wrapper.emitted<[ClientMessage]>('command')).toHaveLength(2)
        answer(initial.requestId)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('button').attributes('data-available')).toBe('false')
        answer()
        await wrapper.vm.$nextTick()
        expect(wrapper.get('button').attributes('data-available')).toBe('true')
        await wrapper.get('button').trigger('click')
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }))
        expect(
            wrapper
                .emitted<[ClientMessage]>('command')!
                .flat()
                .filter((command) => command.type === 'auto_action')
        ).toHaveLength(1)
        expect(wrapper.text()).toContain('Подходим')
        expect(
            wrapper
                .findAll('[role="status"] [data-input-icon]')
                .map((key) => key.attributes('data-input-icon'))
        ).toEqual(['W', 'A', 'S', 'D', 'Esc'])
        expect(wrapper.find('[data-input-icon="F"]').exists()).toBe(false)
        expect(previewPlanting).toHaveBeenLastCalledWith({ x: 216, y: 200 }, true, {
            x: 10,
            y: 10,
            width: 32,
            height: 16,
        })
        wrapper.unmount()
        expect(
            onCommand.mock.calls.flat().some((command) => command.type === 'cancel_control')
        ).toBe(false)
    } finally {
        if (wrapper.exists()) wrapper.unmount()
    }
})
it('lets a first touch select and a second touch confirm, then Esc cancels the route', async () => {
    const { wrapper, answer, pick } = setup()
    try {
        pick({ x: 248, y: 232 })
        await vi.advanceTimersByTimeAsync(110)
        answer()
        await wrapper.vm.$nextTick()
        expect(
            wrapper
                .emitted<[ClientMessage]>('command')!
                .flat()
                .some((command) => command.type === 'auto_action')
        ).toBe(false)
        pick({ x: 248, y: 232 })
        await wrapper.vm.$nextTick()
        expect(wrapper.emitted<[ClientMessage]>('command')!.at(-1)).toEqual([
            { type: 'auto_action', action: { kind: 'plant_tree', position: { x: 248, y: 232 } } },
        ])
        wrapper.element.setAttribute('inert', '')
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }))
        expect(wrapper.emitted('close')).toBeUndefined()
        wrapper.element.removeAttribute('inert')
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }))
        expect(wrapper.emitted<[ClientMessage]>('command')!.at(-1)).toEqual([
            { type: 'cancel_control' },
        ])
        expect(wrapper.emitted('close')).toHaveLength(1)
    } finally {
        wrapper.unmount()
    }
})

it('requires a first touch to select even the initially proposed plot', async () => {
    const { wrapper, latest, answer, pick } = setup()
    try {
        answer()
        await wrapper.vm.$nextTick()
        const command = latest()
        if (command.type !== 'plant_tree_preview') throw new Error('No preview')
        pick(command.position)
        expect(
            wrapper
                .emitted<[ClientMessage]>('command')!
                .flat()
                .some((message) => message.type === 'auto_action')
        ).toBe(false)
        pick(command.position)
        expect(
            wrapper
                .emitted<[ClientMessage]>('command')!
                .flat()
                .filter((message) => message.type === 'auto_action')
        ).toHaveLength(1)
    } finally {
        wrapper.unmount()
    }
})

it('closes an unanswered submission after 500ms even when the frozen player reference never changes', async () => {
    const { wrapper, player, answer } = setup(true)
    try {
        answer()
        await wrapper.vm.$nextTick()
        await wrapper.get('button').trigger('click')
        await vi.advanceTimersByTimeAsync(499)
        await wrapper.setProps({ player })
        expect(wrapper.emitted('close')).toBeUndefined()
        await vi.advanceTimersByTimeAsync(1)
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(Object.isFrozen(player)).toBe(true)
    } finally {
        wrapper.unmount()
    }
})

it('keeps a real planting approach open at the fallback deadline and closes on its authoritative completion', async () => {
    const { wrapper, player, answer } = setup(true)
    try {
        answer()
        await wrapper.vm.$nextTick()
        await wrapper.get('button').trigger('click')
        await wrapper.setProps({
            player: {
                ...player,
                control: {
                    mode: 'action',
                    targetId: null,
                    action: { kind: 'plant_tree', position: { x: 8, y: 24 } },
                },
            },
        })
        await vi.advanceTimersByTimeAsync(1000)
        expect(wrapper.emitted('close')).toBeUndefined()
        await wrapper.setProps({ player: { ...player, control: { mode: 'none', targetId: null } } })
        expect(wrapper.emitted('close')).toHaveLength(1)
    } finally {
        wrapper.unmount()
    }
})

it('disposes the independent submission deadline when the panel unmounts', async () => {
    const { wrapper, answer } = setup(true)
    answer()
    await wrapper.vm.$nextTick()
    await wrapper.get('button').trigger('click')
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('close')).toBeUndefined()
})
