import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { CharacterWindowView } from '@/entities/character-window'

import AutomationWindow from './AutomationWindow.vue'
import SocialWindow from './SocialWindow.vue'

const options = {
    attachTo: document.body,
    slots: {
        default: `
            <button id="before">Before</button>
            <details><summary>Summary</summary><button>Hidden action</button></details>
            <div inert><button>Unavailable action</button></div>
            <textarea id="after"></textarea>
        `,
    },
}

it.each([
    ['character', () => mount(CharacterWindowView, { ...options, props: { nickname: 'A' } })],
    ['automation', () => mount(AutomationWindow, { ...options, props: { title: 'A' } })],
    ['social', () => mount(SocialWindow, { ...options, props: { title: 'A' } })],
] as const)('keeps Tab and Shift+Tab on visible controls in the %s window', async (_, open) => {
    const wrapper = open()
    try {
        await flushPromises()
        const before = wrapper.get<HTMLButtonElement>('#before')
        const summary = wrapper.get('summary')
        const after = wrapper.get('textarea')
        before.element.focus()
        await before.trigger('keydown', { code: 'Tab', ctrlKey: true })
        expect(document.activeElement).toBe(before.element)
        await before.trigger('keydown', { code: 'Tab' })
        expect(document.activeElement).toBe(summary.element)
        await summary.trigger('keydown', { code: 'Tab' })
        expect(document.activeElement).toBe(after.element)
        await after.trigger('keydown', { code: 'Tab', shiftKey: true })
        expect(document.activeElement).toBe(summary.element)
    } finally {
        wrapper.unmount()
    }
})
