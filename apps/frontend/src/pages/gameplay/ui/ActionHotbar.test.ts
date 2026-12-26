import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import { characterFixture } from '../../../game/testing/characterFixture'
import ActionHotbar from './ActionHotbar.vue'

describe('four explicit hotbar bindings', () => {
    it('accepts an inventory assignment while blocked but does not consume food or move focus', async () => {
        const player = characterFixture('self', {
            inventory: [{ instanceId: 'apple-1', itemId: 'food' }],
            health: { kind: 'exact', current: 27, max: 30 },
        })
        const wrapper = mount(ActionHotbar, {
            props: { player, characters: [player], blocked: true },
        })
        try {
            const focused = document.activeElement
            wrapper.vm.assignItem(3, 'food')
            await wrapper.vm.$nextTick()
            expect(wrapper.findAll('.hotbar-slot')[3]!.attributes('aria-label')).toContain(
                '4: Яблоко'
            )
            expect(wrapper.get('.hotbar-slot small').text()).toBe('1')
            expect(wrapper.find('.hotbar-picker').exists()).toBe(false)
            expect(document.activeElement).toBe(focused)
            wrapper.vm.activate(3)
            expect(wrapper.emitted('command')).toBeUndefined()
            expect(wrapper.emitted('cancel')).toBeUndefined()
            wrapper.vm.assignItem(4, 'food')
            wrapper.vm.assignItem(-1, 'food')
            await wrapper.vm.$nextTick()
            expect(wrapper.findAll('.hotbar-slot')).toHaveLength(4)
            await wrapper.setProps({ blocked: false })
            wrapper.vm.activate(3)
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'inventory_action', action: 'eat', itemInstanceId: 'apple-1' }],
            ])
            await wrapper.setProps({ player: { ...player, inventory: [] } })
            wrapper.vm.assignItem(0, 'food')
            await wrapper.vm.$nextTick()
            expect(wrapper.findAll('.hotbar-slot')[0]!.attributes('aria-label')).toContain(
                '1: Удар ножом'
            )
            expect(wrapper.get('.hotbar-slot small').text()).toBe('0')
        } finally {
            wrapper.unmount()
        }
    })
    it('starts with its basic action, binds food by type, consumes a real instance, keeps a zero count and resets on new identity', async () => {
        const player = characterFixture('self', {
            inventory: [{ instanceId: 'apple-1', itemId: 'food', quantity: 1 }],
            health: { kind: 'exact', current: 27, max: 30 },
        })
        const wrapper = mount(ActionHotbar, {
            props: { player, characters: [player], blocked: false },
        })
        try {
            const slots = wrapper.findAll('.hotbar-slot')
            expect(slots).toHaveLength(4)
            for (const [index, slot] of slots.entries()) {
                const key = slot.get('kbd [data-input-icon]')
                expect(key.attributes('data-input-icon')).toBe(String(index + 1))
                expect(key.attributes('aria-hidden')).toBe('true')
                expect(slot.attributes('aria-label')).toContain(`Shift+${index + 1}`)
            }
            expect(wrapper.findAll('.hotbar-slot small')).toHaveLength(0)
            await wrapper.vm.edit(3)
            await flushPromises()
            expect(wrapper.find('.hotbar-picker h2 [data-input-icon="4"]').exists()).toBe(true)
            expect(wrapper.find('.hotbar-picker button [data-input-icon="Esc"]').exists()).toBe(
                true
            )
            await wrapper
                .findAll('.hotbar-picker button')
                .find((button) => button.text().startsWith('Яблоко'))!
                .trigger('click')
            wrapper.vm.activate(3)
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'inventory_action', action: 'eat', itemInstanceId: 'apple-1' }],
            ])
            const appleImage = wrapper.get('.hotbar-item').attributes('src')
            await wrapper.setProps({ player: { ...player, inventory: [] } })
            expect(wrapper.get('.hotbar-slot small').text()).toBe('0')
            expect(wrapper.get('.hotbar-item').attributes('src')).toBe(appleImage)
            wrapper.vm.activate(3)
            expect(wrapper.emitted('command')).toHaveLength(1)
            await wrapper.setProps({ player: characterFixture('new-life') })
            expect(wrapper.find('.hotbar-slot small').exists()).toBe(false)
        } finally {
            wrapper.unmount()
        }
    })
    it('shows the expected prayer cost and sends the preferred focus for triage', async () => {
        const player = characterFixture('self', {
            health: { kind: 'exact', current: 5, max: 24 },
            abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
        })
        const wrapper = mount(ActionHotbar, {
            props: { player, characters: [player], prayerFocusId: player.id, blocked: false },
        })
        try {
            await wrapper.vm.edit(0)
            await wrapper.get('.hotbar-picker button').trigger('click')
            const description = wrapper.get('.hotbar-slot').attributes('aria-description')
            expect(description).toBe('Восстановить self · 5 MP · 3 с')
            wrapper.vm.activate(0)
            expect(wrapper.emitted('command')).toEqual([
                [
                    {
                        type: 'use_ability',
                        abilityId: 'pray',
                        targeting: { mode: 'triage', preferredTargetId: player.id },
                    },
                ],
            ])
        } finally {
            wrapper.unmount()
        }
    })
})

it('closes its assignment picker with Escape after a background click', async () => {
    const player = characterFixture('self')
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player], blocked: false },
        attachTo: document.body,
    })
    try {
        await wrapper.vm.edit(0)
        expect(wrapper.find('.hotbar-picker').exists()).toBe(true)
        ;(document.activeElement as HTMLElement).blur()
        document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }))
        await wrapper.vm.$nextTick()
        expect(wrapper.find('.hotbar-picker').exists()).toBe(false)
    } finally {
        wrapper.unmount()
    }
})

it('keeps apples and energy food independent and selects a fresh instance of the bound kind', async () => {
    const player = characterFixture('self', {
        inventory: [
            { instanceId: 'apple', itemId: 'food' },
            { instanceId: 'expired', itemId: 'road_flatbread', expiresAt: 100 },
            { instanceId: 'fresh', itemId: 'road_flatbread', expiresAt: 200 },
        ],
    })
    player.resources.energy = { kind: 'exact', current: 10, max: 100 }
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player], blocked: false, realTime: 100 },
    })
    try {
        wrapper.vm.assignItem(1, 'food')
        wrapper.vm.assignItem(2, 'road_flatbread')
        await wrapper.vm.$nextTick()
        const slot = (index: number) => wrapper.findAll('.hotbar-slot')[index]!
        expect(slot(1).attributes('aria-description')).toContain('ничего не восстановит')
        expect(slot(2).get('small').text()).toBe('1')
        wrapper.vm.activate(1)
        wrapper.vm.activate(2)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'inventory_action', action: 'eat', itemInstanceId: 'fresh' }],
        ])
        await wrapper.setProps({ realTime: 200 })
        expect(slot(2).attributes('aria-description')).toContain('Нет свежего предмета')
    } finally {
        wrapper.unmount()
    }
})

it('allows food when satiety alone is below full', async () => {
    const player = characterFixture('hungry', {
        inventory: [{ instanceId: 'apple', itemId: 'food' }],
        health: { kind: 'exact', current: 30, max: 30 },
    })
    player.resources.satiety = 99
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player], blocked: false },
    })
    try {
        wrapper.vm.assignItem(1, 'food')
        await wrapper.vm.$nextTick()
        const slot = wrapper.findAll('.hotbar-slot')[1]!
        expect(slot.attributes('aria-description')).toContain('+15 к сытости')
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'inventory_action', action: 'eat', itemInstanceId: 'apple' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('allows a fresh loaf at full reserves when the server offers Satiety', async () => {
    const player = characterFixture('full', {
        inventory: [{ instanceId: 'loaf', itemId: 'bread' }],
        health: { kind: 'exact', current: 30, max: 30 },
    })
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player], blocked: false },
    })
    try {
        wrapper.vm.assignItem(1, 'bread')
        await wrapper.vm.$nextTick()
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toBeUndefined()
        await wrapper.setProps({ player: { ...player, canGainBakedSatiety: true } })
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'inventory_action', action: 'eat', itemInstanceId: 'loaf' }],
        ])
    } finally {
        wrapper.unmount()
    }
})
