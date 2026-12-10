import { afterEach, beforeEach, expect, it } from 'vitest'

import { focusableControls, isUiAvailable, trapPanelTab } from './panelFocus'

let panel: HTMLElement

beforeEach(() => {
    panel = document.createElement('section')
    panel.tabIndex = -1
    document.body.append(panel)
})
afterEach(() => panel.remove())

function tab(options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { code: 'Tab', cancelable: true, ...options })
    trapPanelTab(event, panel)
    return event
}

it('skips unavailable controls and includes links, editors and keyboard-accessible SVG', () => {
    panel.innerHTML = `
        <button id="first"></button>
        <button disabled></button>
        <fieldset disabled><input /></fieldset>
        <button aria-disabled="true"></button>
        <div hidden><button></button></div>
        <div inert><input /></div>
        <div aria-hidden="true"><input /></div>
        <div style="display:none"><button></button></div>
        <div style="visibility:hidden"><button></button></div>
        <input type="hidden" />
        <button tabindex="-1"></button>
        <a href="#help" id="help"></a>
        <textarea id="notes"></textarea>
        <svg><g id="star" tabindex="0"></g></svg>
    `
    expect(focusableControls(panel).map((control) => control.id)).toEqual([
        'first',
        'help',
        'notes',
        'star',
    ])
    expect(isUiAvailable(panel)).toBe(true)
    panel.parentElement!.setAttribute('inert', '')
    try {
        expect(isUiAvailable(panel)).toBe(false)
    } finally {
        panel.parentElement!.removeAttribute('inert')
    }
    panel.remove()
    expect(isUiAvailable(panel)).toBe(false)
})

it('visits summaries and only the expanded portions of nested details, in either direction', () => {
    panel.innerHTML = `
        <details><summary id="outer">Open</summary>
            <details><summary id="inner">More</summary><button id="inside"></button></details>
        </details>
        <button id="last"></button>
    `
    panel.focus()
    expect(tab({ shiftKey: true }).defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('last')
    tab()
    expect(document.activeElement?.id).toBe('outer')
    tab()
    expect(document.activeElement?.id).toBe('last')
    const [outer, inner] = panel.querySelectorAll('details')
    outer!.open = true
    tab({ shiftKey: true })
    expect(document.activeElement?.id).toBe('inner')
    inner!.open = true
    tab()
    expect(document.activeElement?.id).toBe('inside')
})

it('leaves reserved shortcuts alone and traps unmodified Tab in an empty dialog', () => {
    panel.innerHTML = '<button disabled></button>'
    for (const options of [
        { ctrlKey: true },
        { metaKey: true },
        { altKey: true },
        { isComposing: true },
    ]) {
        expect(tab(options).defaultPrevented).toBe(false)
    }
    expect(document.activeElement).toBe(document.body)
    expect(tab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(panel)
    panel.innerHTML = '<button></button>'
    const handled = new KeyboardEvent('keydown', { code: 'Tab', cancelable: true })
    handled.preventDefault()
    trapPanelTab(handled, panel)
    expect(document.activeElement).toBe(panel)
})
