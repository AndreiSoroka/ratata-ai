import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { characterFixture } from '@/game/testing/characterFixture'

import InventoryOverlay from './InventoryOverlay.vue'

it.each([
    { archetype: 'slime', creatureType: 'ooze', itemId: 'old_sword' },
    { archetype: 'human', creatureType: 'undead', itemId: 'food' },
] as const)('keeps only available item actions for a $creatureType', async (scenario) => {
    const { archetype, creatureType, itemId } = scenario
    const wrapper = mount(InventoryOverlay, {
        props: {
            character: characterFixture('self', {
                archetype,
                creatureType,
                inventory: [{ instanceId: 'loot', itemId }],
            }),
            chests: [{ id: 'chest', itemCount: 0, position: { x: 0, y: 0 }, state: 'closed' }],
        },
        attachTo: document.body,
    })
    try {
        await wrapper.get('[data-item-instance-id="loot"]').trigger('click')
        const actions = wrapper.findAll('.inventory-actions button')
        expect(actions.map((button) => button.text())).toEqual(['Выбросить', 'Положить в сундук'])
        const [drop, stash] = actions
        await drop!.trigger('keydown', { code: 'Digit1', shiftKey: true })
        expect(wrapper.emitted('assignHotbar')).toBeUndefined()
        await drop!.trigger('click')
        await stash!.trigger('click')
        expect(wrapper.emitted('inventoryAction')).toEqual([
            [{ action: 'drop', itemInstanceId: 'loot' }],
            [{ action: 'stash', itemInstanceId: 'loot' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('sends discard when the player disposes of spoiled food', async () => {
    const wrapper = mount(InventoryOverlay, {
        props: {
            character: characterFixture('self', {
                inventory: [{ instanceId: 'spoiled', itemId: 'spoiled_food' }],
            }),
            chests: [],
        },
        attachTo: document.body,
    })
    try {
        await wrapper.get('[data-item-instance-id="spoiled"]').trigger('click')
        const button = wrapper.get('.inventory-actions button')
        expect(button.text()).toBe('Утилизировать')
        await button.trigger('click')
        expect(wrapper.emitted('inventoryAction')).toEqual([
            [{ action: 'discard', itemInstanceId: 'spoiled' }],
        ])
    } finally {
        wrapper.unmount()
    }
})
