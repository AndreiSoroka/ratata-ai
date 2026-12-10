import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import QuestRewardChoice from './QuestRewardChoice.vue'

it('keeps the reward choices in a native radio group and follows updates from the owner', async () => {
    const view = mount(QuestRewardChoice, { props: { modelValue: 'party_equal' } })
    try {
        const equal = view.get<HTMLInputElement>('input[value="party_equal"]')
        const all = view.get<HTMLInputElement>('input[value="submitter"]')
        expect(equal.element.type).toBe('radio')
        expect(equal.element.name).toBeTruthy()
        expect(equal.element.name).toBe(all.element.name)
        expect(equal.attributes('aria-label')).toBe('Поровну группе')
        expect(all.attributes('aria-label')).toBe('Вся награда сдающему')
        expect(equal.element.checked).toBe(true)
        await all.setValue(true)
        expect(view.emitted('update:modelValue')).toEqual([['submitter']])
        await view.setProps({ modelValue: 'submitter', disabled: true })
        expect(all.element.checked).toBe(true)
        expect(equal.element.checked).toBe(false)
        expect(all.element.matches(':disabled')).toBe(true)
        expect(equal.element.matches(':disabled')).toBe(true)
    } finally {
        view.unmount()
    }
})

it('moves focus with WASD and leaves modified F, composition and held confirmation alone', async () => {
    const view = mount(QuestRewardChoice, {
        attachTo: document.body,
        props: { modelValue: 'party_equal' },
    })
    try {
        const equal = view.get<HTMLInputElement>('input[value="party_equal"]')
        const all = view.get<HTMLInputElement>('input[value="submitter"]')
        equal.element.focus()
        await equal.trigger('keydown', { code: 'KeyD' })
        expect(document.activeElement).toBe(all.element)
        expect(view.emitted('update:modelValue')).toEqual([['submitter']])
        await view.setProps({ modelValue: 'submitter' })
        for (const modifier of ['metaKey', 'ctrlKey', 'altKey', 'isComposing', 'repeat']) {
            await equal.trigger('keydown', { code: 'KeyF', [modifier]: true })
        }
        expect(view.emitted('update:modelValue')).toHaveLength(1)
        await equal.trigger('keydown', { code: 'KeyF' })
        expect(view.emitted('update:modelValue')).toEqual([['submitter'], ['party_equal']])
    } finally {
        view.unmount()
    }
})
