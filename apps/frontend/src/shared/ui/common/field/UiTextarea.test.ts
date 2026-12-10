import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'

import { type DarkPanelTheme, provideDarkPanelTheme } from '@/shared/ui/theme'

import { UiTextarea, type UiTextareaHandle } from './index'

it('applies frame options to the border and keeps native attributes, events and refs on the textarea', async () => {
    const onInput = vi.fn<(event: Event) => void>()
    const onBlur = vi.fn<(event: FocusEvent) => void>()
    const view = mount(UiTextarea, {
        attachTo: document.body,
        props: { borderWidth: 4, focusRing: false, modelValue: 'Черновик', invalid: true },
        attrs: {
            id: 'draft',
            rows: 12,
            maxlength: 400,
            spellcheck: false,
            'aria-describedby': 'draft-error',
            onInput,
            onBlur,
        },
    })
    try {
        const frame = view.get<HTMLElement>('[data-fantasy-border]')
        const control = view.get('textarea')
        const handle: UiTextareaHandle = view.vm
        expect(frame.element.style.getPropertyValue('--fantasy-border-size')).toBe('4px')
        expect(frame.attributes('data-focus-ring')).toBe('false')
        expect(control.attributes('border-width')).toBeUndefined()
        expect(control.attributes('focus-ring')).toBeUndefined()
        expect(control.attributes('aria-invalid')).toBe('true')
        expect(control.attributes('aria-describedby')).toBe('draft-error')
        expect(control.attributes('spellcheck')).toBe('false')
        expect(control.element.rows).toBe(12)
        expect(control.element.maxLength).toBe(400)
        expect(control.element.id).toBe('draft')
        expect(handle.element).toBe(control.element)
        handle.focus({ preventScroll: true })
        expect(document.activeElement).toBe(control.element)
        handle.select()
        expect(control.element.selectionStart).toBe(0)
        expect(control.element.selectionEnd).toBe('Черновик'.length)
        await control.setValue('Строка 1\nСтрока 2')
        expect(view.emitted('update:modelValue')).toEqual([['Строка 1\nСтрока 2']])
        expect(onInput).toHaveBeenCalledTimes(1)
        expect(onInput.mock.calls[0]![0].target).toBe(control.element)
        await view.setProps({ focusRing: true, invalid: false })
        expect(frame.attributes('data-focus-ring')).toBe('true')
        expect(control.attributes('aria-invalid')).toBeUndefined()
        expect(document.activeElement).toBe(control.element)
        control.element.blur()
        expect(onBlur).toHaveBeenCalledTimes(1)
    } finally {
        view.unmount()
    }
})

it('follows the panel theme while preserving explicit width and restoring the original border', async () => {
    const theme = ref<DarkPanelTheme>()
    const view = mount({
        setup() {
            provideDarkPanelTheme(theme)
            return () => h(UiTextarea, { border: 'border-004', borderWidth: 4 })
        },
    })
    try {
        const frame = view.get<HTMLElement>('[data-fantasy-border]')
        const style = frame.element.style
        expect(frame.attributes('data-focus-ring')).toBe('true')
        expect(frame.attributes('data-fantasy-border')).toBe('border-004')
        theme.value = { border: 'border-018', accent: '#cbb8e9', surface: '#24304ce8' }
        await nextTick()
        expect(frame.attributes('data-fantasy-border')).toBe('border-018')
        expect(style.getPropertyValue('--fantasy-border-size')).toBe('4px')
        expect(style.getPropertyValue('--ui-themed-panel-accent')).toBe(theme.value.accent)
        expect(style.getPropertyValue('--ui-themed-panel-surface')).toBe(theme.value.surface)
        theme.value = undefined
        await nextTick()
        expect(frame.attributes('data-fantasy-border')).toBe('border-004')
        expect(style.getPropertyValue('--ui-themed-panel-accent')).toBe('')
        expect(style.getPropertyValue('--fantasy-border-size')).toBe('4px')
    } finally {
        view.unmount()
    }
})
