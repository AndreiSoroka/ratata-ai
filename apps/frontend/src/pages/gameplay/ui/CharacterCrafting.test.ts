import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { adventureFixture } from '@/game/testing/characterFixture'

import CharacterCrafting from './CharacterCrafting.vue'

it('shows the arrow yield and checks the full brushwood cost of a slingshot', async () => {
    const adventure = adventureFixture()
    adventure.materials.brushwood = 3
    adventure.recipes = [
        {
            id: 'slingshot',
            itemId: 'slingshot',
            label: 'Сделать рогатку',
            cost: { brushwood: 3 },
        },
        {
            id: 'wooden_arrow',
            itemId: 'wooden_arrow',
            label: 'Сделать деревянные стрелы',
            cost: { wood: 1 },
            outputQuantity: 10,
        },
    ]
    const stack = { itemId: 'brushwood', instanceId: 'twigs', quantity: 3 } as const
    const wrapper = mount(CharacterCrafting, {
        props: { adventure, alive: true, inventory: [{ ...stack, spendableQuantity: 2 }] },
    })
    expect(wrapper.text()).toContain('Хворост: 3')
    expect(wrapper.text()).toContain('Хворост × 1')
    expect(wrapper.text()).toContain('× 10')
    const button = wrapper.get('button')
    expect(button.attributes('disabled')).toBeDefined()
    await wrapper.setProps({ inventory: [stack] })
    expect(wrapper.text()).not.toContain('Хворост × 1')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    expect(wrapper.emitted('command')).toEqual([[{ recipeId: 'slingshot', type: 'craft' }]])
    wrapper.unmount()
})
