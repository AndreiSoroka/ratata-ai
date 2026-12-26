import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { UiKeyHint, type UiKeyHintProps } from './index'

function renderHint(props: UiKeyHintProps) {
    const wrapper = mount(UiKeyHint, { props })
    expect(wrapper.text()).toBe(props.text)
    return wrapper.findAll('[data-input-icon]').map((icon) => {
        expect(icon.attributes('aria-hidden')).toBe('true')
        return icon.attributes('data-input-icon')
    })
}

it('preserves the localized text once while displaying only the declared keys', () => {
    expect(
        renderHint({ text: 'FOOD · NPC · 14 · F / Enter · Esc', keys: ['F', 'C', '1', 'Enter'] })
    ).toEqual(['F', 'Enter'])
    expect(renderHint({ text: 'Enter the chapel · F', keys: [] })).toEqual([])
})

it('can switch keyboard artwork without changing the shortcut or its accessible text', async () => {
    const wrapper = mount(UiKeyHint, { props: { text: 'Esc', keys: ['Esc'], size: 16 } })
    const key = wrapper.get<HTMLElement>('[data-input-icon="Esc"]')
    expect(key.element.style.backgroundPositionY).toBe('0px')
    await wrapper.setProps({ variant: 'dark' })
    expect(key.element.style.backgroundPositionY).toBe('-128px')
    expect(wrapper.text()).toBe('Esc')
})

it('keeps adjacent arrows, alternatives, chords and ranges together', () => {
    const text = '←→ / A D · ↑↓ / W S · Shift+Tab/E · Shift+1–4'
    const wrapper = mount(UiKeyHint, {
        props: { text, keys: ['←', '→', 'A', 'D', '↑', '↓', 'W', 'S', 'Shift', 'Tab', 'E', '1–4'] },
    })
    expect(wrapper.text()).toBe(text)
    expect(wrapper.findAll('.ui-key-hint__group').map((group) => group.text())).toEqual(
        text.split(' · ')
    )
    expect(
        wrapper.findAll('[data-input-icon]').map((icon) => icon.attributes('data-input-icon'))
    ).toEqual([
        'ArrowLeft',
        'ArrowRight',
        'A',
        'D',
        'ArrowUp',
        'ArrowDown',
        'W',
        'S',
        'Shift',
        'Tab',
        'E',
        'Shift',
        '1',
        '4',
    ])
})

it.each(['Стрелки', 'стрелками', 'Arrow keys', 'arrows'])(
    'renders the direction group for %s',
    (text) => {
        expect(renderHint({ text, keys: ['Arrows'] })).toEqual([
            'ArrowLeft',
            'ArrowUp',
            'ArrowDown',
            'ArrowRight',
        ])
    }
)

it('updates the displayed shortcuts and size when the text or bindings change', async () => {
    const wrapper = mount(UiKeyHint, { props: { text: 'WASD · Пробел', keys: ['WASD', 'Space'] } })
    expect(wrapper.findAll('[data-input-icon]')).toHaveLength(5)
    await wrapper.setProps({ text: '+ / − to zoom', keys: ['+', '−'], size: 16 })
    expect(wrapper.findAll('[data-input-icon]')).toHaveLength(2)
    expect(wrapper.get('[data-input-icon="-"]').attributes('style')).toContain('width: 16px')
})
