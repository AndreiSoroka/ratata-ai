import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import ExchangeDraftRow from './ExchangeDraftRow.vue'

it('clamps draft quantities on input and restores the owner value on blur', async () => {
    const view = mount(ExchangeDraftRow, {
        props: {
            item: { instanceId: 'apple', itemId: 'food', quantity: 5 },
            available: 4,
            selected: 2,
        },
    })
    try {
        const input = view.get<HTMLInputElement>('#exchange-apple')
        expect(input.attributes('aria-label')).toBe('Количество: Яблоко × 5')
        expect(input.element.type).toBe('number')
        expect(input.element.inputMode).toBe('numeric')
        expect(input.element.min).toBe('0')
        expect(input.element.max).toBe('4')
        expect(input.element.step).toBe('1')
        await input.setValue('6')
        expect(input.element.value).toBe('4')
        await input.setValue('2.8')
        expect(input.element.value).toBe('2')
        await input.setValue('')
        expect(input.element.value).toBe('')
        await input.trigger('blur')
        expect(input.element.value).toBe('2')
        expect(view.emitted('change')).toEqual([[4], [2], [0]])
        await view.setProps({ selected: 0, available: 0 })
        expect(input.element.disabled).toBe(true)
        expect(input.element.value).toBe('0')
    } finally {
        view.unmount()
    }
})

it('keeps the gold field editable when no gold is available', async () => {
    const view = mount(ExchangeDraftRow, { props: { available: 0, selected: 0 } })
    try {
        const input = view.get('input')
        expect(input.attributes('aria-label')).toBe('Предложить золото')
        expect(input.element.disabled).toBe(false)
        await input.setValue('3')
        expect(input.element.value).toBe('0')
        expect(view.emitted('change')).toEqual([[0]])
    } finally {
        view.unmount()
    }
})
