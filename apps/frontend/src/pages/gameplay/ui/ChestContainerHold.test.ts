import { type ClientMessage, INVENTORY_CAPACITY } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'

import { characterFixture } from '@/game/testing/characterFixture'

import { provideChestOpeningKey } from '../model/chestOpeningKey'
import { TAKE_ALL_HOLD_MS } from '../model/useChestTakeAll'
import ChestContainer from './ChestContainer.vue'

const chest = {
    chestId: 'chest',
    items: [
        { instanceId: 'boots', itemId: 'boots' as const },
        { instanceId: 'food', itemId: 'food' as const },
    ],
}
const player = characterFixture('self', {
    inventory: [{ instanceId: 'wood', itemId: 'wood' }],
})
const takeAll = { type: 'take_all_chest_items', chestId: 'chest' }
const f = { code: 'KeyF', key: 'а' }

beforeEach(() => {
    vi.useFakeTimers()
})
afterEach(() => {
    vi.useRealTimers()
})

it('only confirms the selected row on release before the hold threshold', async () => {
    const view = mount(ChestContainer, { props: { chest, player }, attachTo: document.body })
    try {
        await nextTick()
        const first = view.get('[data-dialog-action="chest:boots"]')
        const all = view.get('[data-dialog-action="all"]')
        expect(all.text()).toContain('Удерживайте')
        expect(all.get('[data-input-icon="F"]').attributes('aria-label')).toBe('F')
        await first.trigger('keydown', f)
        vi.advanceTimersByTime(TAKE_ALL_HOLD_MS - 1)
        expect(all.attributes('data-highlighted')).toBe('true')
        expect(view.emitted('command')).toBeUndefined()
        await first.trigger('keyup', f)
        vi.advanceTimersByTime(TAKE_ALL_HOLD_MS)
        expect(all.attributes('data-highlighted')).not.toBe('true')
        expect(view.emitted('command')).toEqual([
            [{ type: 'take_chest_item', chestId: 'chest', itemInstanceId: 'boots' }],
        ])
    } finally {
        view.unmount()
    }
})

it.each(['chest:boots', 'bag:wood'])('takes all once while holding F on %s', async (action) => {
    const view = mount(ChestContainer, { props: { chest, player }, attachTo: document.body })
    try {
        await nextTick()
        const row = view.get<HTMLButtonElement>(`[data-dialog-action="${action}"]`)
        row.element.focus()
        await row.trigger('keydown', f)
        vi.advanceTimersByTime(TAKE_ALL_HOLD_MS - 1)
        await row.trigger('keydown', { ...f, repeat: true })
        await view.setProps({ chest: { ...chest, items: [...chest.items] } })
        expect(view.emitted('command')).toBeUndefined()
        vi.advanceTimersByTime(1)
        expect(view.emitted('command')).toEqual([[takeAll]])
        await row.trigger('keydown', { ...f, repeat: true })
        await row.trigger('keyup', f)
        vi.advanceTimersByTime(TAKE_ALL_HOLD_MS)
        expect(view.emitted('command')).toEqual([[takeAll]])
    } finally {
        view.unmount()
    }
})

it.each(['blur', 'hidden', 'escape', 'navigation', 'removal', 'switch', 'unmount', 'modifier'])(
    'cancels the pending tap and hold on %s',
    async (reason) => {
        const view = mount(ChestContainer, { props: { chest, player }, attachTo: document.body })
        try {
            await nextTick()
            const row = view.get('[data-dialog-action="chest:boots"]')
            await row.trigger('keydown', { ...f, ctrlKey: reason === 'modifier' })
            vi.advanceTimersByTime(100)
            if (reason === 'blur') window.dispatchEvent(new Event('blur'))
            if (reason === 'hidden') document.dispatchEvent(new Event('visibilitychange'))
            if (reason === 'escape') await row.trigger('keydown', { code: 'Escape' })
            if (reason === 'navigation') await row.trigger('keydown', { code: 'KeyS' })
            if (reason === 'removal')
                await view.setProps({ chest: { ...chest, items: chest.items.slice(1) } })
            if (reason === 'switch') await view.setProps({ chest: { ...chest, chestId: 'other' } })
            if (reason === 'unmount') view.unmount()
            vi.advanceTimersByTime(TAKE_ALL_HOLD_MS)
            if (reason !== 'unmount') await view.get('[role="dialog"]').trigger('keyup', f)
            expect(view.emitted('command')).toBeUndefined()
        } finally {
            if (reason !== 'unmount') view.unmount()
        }
    }
)

it('skips an unavailable first stack and cancels the hold when capacity disappears', async () => {
    const full = characterFixture('self', {
        inventory: Array.from({ length: INVENTORY_CAPACITY }, (_, index) => ({
            instanceId: `food-${index}`,
            itemId: 'food',
            quantity: index === 0 ? 4 : 5,
        })),
    })
    const view = mount(ChestContainer, { props: { chest, player: full }, attachTo: document.body })
    try {
        await nextTick()
        const food = view.get('[data-dialog-action="chest:food"]')
        expect(document.activeElement).toBe(food.element)
        await food.trigger('keydown', f)
        await view.setProps({
            player: {
                ...full,
                inventory: full.inventory.map((item) => ({ ...item, quantity: 5 })),
            },
        })
        vi.advanceTimersByTime(TAKE_ALL_HOLD_MS)
        expect(view.emitted('command')).toBeUndefined()
    } finally {
        view.unmount()
    }
})

it.each(['held', 'released', 'released inside', 'blurred', 'different chest', 'pointer'])(
    'counts the time before server confirmation only for the matching opening press (%s)',
    async (mode) => {
        const visible = ref(false)
        const command = vi.fn<(message: ClientMessage) => void>()
        const host = mount(
            defineComponent({
                setup() {
                    const opening = provideChestOpeningKey()
                    return () =>
                        visible.value
                            ? h(ChestContainer, { chest, player, onCommand: command })
                            : h('button', {
                                  onKeydown: () =>
                                      opening.request(
                                          mode === 'different chest' ? 'other' : chest.chestId
                                      ),
                              })
                },
            }),
            { attachTo: document.body }
        )
        try {
            const button = host.get('button')
            await button.trigger('keydown', f)
            if (mode === 'released') await button.trigger('keyup', f)
            if (mode === 'blurred') window.dispatchEvent(new Event('blur'))
            if (mode === 'pointer') await button.trigger('pointerdown')
            vi.advanceTimersByTime(200)
            visible.value = true
            await nextTick()
            await nextTick()
            const first = host.get('[data-dialog-action="chest:boots"]')
            await first.trigger('keydown', { ...f, repeat: true })
            vi.advanceTimersByTime(TAKE_ALL_HOLD_MS - 201)
            expect(command).not.toHaveBeenCalled()
            if (mode === 'released inside') await first.trigger('keyup', f)
            vi.advanceTimersByTime(1)
            await first.trigger('keyup', f)
            expect(command.mock.calls).toEqual(mode === 'held' ? [[takeAll]] : [])
        } finally {
            host.unmount()
        }
    }
)
