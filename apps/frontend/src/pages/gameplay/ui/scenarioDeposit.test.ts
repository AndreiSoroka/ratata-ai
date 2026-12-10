import { buildScenarioFromTemplate } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { automationFixture } from '@/game/testing/automationFixture'

import ScenarioPanel from './ScenarioPanel.vue'

it('preserves every miner product in each independent deposit when editing and saving', async () => {
    const automation = automationFixture()
    const miner = buildScenarioFromTemplate('miner', 'iron', 'Шахтёр', {
        resource: 'iron_ore',
        workMarkerId: 'marker-1',
        storageMarkerId: 'marker-2',
    })
    automation.scenarios = [miner]
    const wrapper = mount(ScenarioPanel, {
        props: { automation, playerId: 'self', available: true, targets: [] },
    })
    try {
        const fields = () =>
            wrapper
                .findAll('select')
                .filter((select) => select.find('option[value="bread"]').exists())
        const values = () => fields().map((field) => field.element.value)
        const click = (name: string) =>
            wrapper
                .findAll('button')
                .find((button) => button.text() === name)!
                .trigger('click')
        expect(values()).toEqual(['iron_ore', 'stone', '', 'iron_ore', 'stone', ''])
        expect(fields()[0]!.get('option[value="stone"]').element).toHaveProperty('disabled', true)
        await fields()[0]!.setValue('wood')
        await fields()[2]!.setValue('bread')
        expect(values()).toEqual(['wood', 'stone', 'bread', '', 'iron_ore', 'stone', ''])
        await fields()[0]!.setValue('')
        expect(values()).toEqual(['stone', 'bread', '', 'iron_ore', 'stone', ''])
        await click('Сохранить')
        expect(wrapper.emitted('command')?.[0]?.[0]).toMatchObject({
            type: 'scenario_save',
            scenario: {
                main: [...miner.main.slice(0, 3), { kind: 'deposit', itemIds: ['stone', 'bread'] }],
                sequences: miner.sequences,
            },
        })
        await fields()[0]!.setValue('')
        await fields()[0]!.setValue('')
        expect(values()).toEqual(['', 'iron_ore', 'stone', ''])
        await click('Псевдокод')
        expect(wrapper.get('textarea').element.value).toContain('deposit acquired iron_ore, stone')
    } finally {
        wrapper.unmount()
    }
})
