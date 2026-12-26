import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import GameMenu from './GameMenu.vue'

it.each([
    ['KeyP', 'з', 'character'],
    ['KeyI', 'ш', 'inventory'],
] as const)(
    'handles %s only on a fresh, available shortcut in the menu',
    async (code, key, action) => {
        const view = mount(GameMenu, {
            props: { automationAvailable: false, inventoryAvailable: false },
            attachTo: document.body,
        })
        try {
            const resume = view.get('[data-dialog-action="resume"]')
            expect(resume.attributes('aria-keyshortcuts')).toBe('Escape')
            await resume.trigger('keydown', { code, key })
            await view.setProps({ automationAvailable: true, inventoryAvailable: true })
            for (const modifier of ['altKey', 'metaKey', 'ctrlKey', 'isComposing', 'repeat']) {
                await resume.trigger('keydown', { code, key, [modifier]: true })
            }
            expect(view.emitted(action)).toBeUndefined()
            await resume.trigger('keydown', { code, key })
            expect(view.emitted(action)).toEqual([[]])
        } finally {
            view.unmount()
        }
    }
)
