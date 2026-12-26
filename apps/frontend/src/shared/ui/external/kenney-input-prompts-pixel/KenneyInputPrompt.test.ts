import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { isKenneyKeyboardIcon, type KenneyInputIcon, KenneyInputPrompt } from './index'
import { ATLAS_COLUMNS, ATLAS_ROWS, keyboardIcons, resolveInputIcon } from './inputIcons'

it('matches the packed PNG and exposes every raw tile independently of keyboard color', () => {
    const png = readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), 'assets/tilemap_packed.png')
    )
    expect(png.readUInt32BE(16)).toBe(ATLAS_COLUMNS * 16)
    expect(png.readUInt32BE(20)).toBe(ATLAS_ROWS * 16)
    for (let tile = 0; tile < 816; tile++) {
        expect(resolveInputIcon(`tile-${tile}`, 'dark')).toEqual({ tile, width: 1, height: 1 })
    }
})

it('maps both keyboards without gaps, overlap or clipped multi-cell keys', () => {
    const occupied: number[] = []
    for (const variant of ['light', 'dark'] as const) {
        for (const icon of keyboardIcons) {
            expect(isKenneyKeyboardIcon(icon)).toBe(true)
            const { tile, width, height } = resolveInputIcon(icon, variant)!
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) occupied.push(tile + x + y * ATLAS_COLUMNS)
            }
        }
    }
    const expected = Array.from(
        { length: 16 * 17 },
        (_, i) => 17 + (i % 17) + Math.floor(i / 17) * 34
    )
    expect(occupied.sort((a, b) => a - b)).toEqual(expected)
})

it('uses the original keyboard positions for actions, navigation and wide keys', () => {
    const keys = { Esc: 17, I: 92, P: 94, F: 123, ArrowUp: 166, ArrowLeft: 169, '0': 60 } as const
    for (const [icon, tile] of Object.entries(keys)) {
        expect(isKenneyKeyboardIcon(icon) && resolveInputIcon(icon)?.tile).toBe(tile)
        expect(isKenneyKeyboardIcon(icon) && resolveInputIcon(icon, 'dark')?.tile).toBe(tile + 272)
    }
    expect(resolveInputIcon('Enter')).toEqual({ tile: 100, width: 2, height: 2 })
    expect(resolveInputIcon('Space')).toEqual({ tile: 235, width: 3, height: 1 })
})

it('exposes an accessible inline image and updates artwork, geometry and semantics in place', async () => {
    const view = mount(KenneyInputPrompt, { props: { icon: 'F' }, attrs: { title: 'Key' } })
    try {
        const element = view.element as HTMLElement
        expect(element.tagName).toBe('SPAN')
        expect(view.attributes()).toMatchObject({ role: 'img', 'aria-label': 'F', title: 'Key' })
        expect(view.attributes('tabindex')).toBeUndefined()
        expect(element.style.width).toBe('16px')
        expect(element.style.backgroundPosition).toBe('-336px -48px')
        await view.setProps({ icon: 'Enter', variant: 'dark', size: 24, label: 'Ввод' })
        expect(view.element).toBe(element)
        expect(view.attributes('aria-label')).toBe('Ввод')
        expect(element.dataset.inputIcon).toBe('Enter')
        expect(element.style.width).toBe('48px')
        expect(element.style.height).toBe('48px')
        expect(element.style.backgroundPosition).toBe('-768px -240px')
        expect(element.style.backgroundSize).toBe('816px 576px')
        await view.setProps({ icon: 'Space', label: '' })
        expect(element.style.width).toBe('72px')
        expect(view.attributes('aria-hidden')).toBe('true')
        expect(view.attributes('aria-label')).toBeUndefined()
        expect(view.attributes('role')).toBeUndefined()
        await view.setProps({ icon: 'tile-815', label: undefined, size: Number.NaN })
        expect(view.attributes('aria-hidden')).toBe('true')
        expect(element.style.backgroundPosition).toBe('-528px -368px')
    } finally {
        view.unmount()
    }
})

it.each(['unknown', 'constructor', '__proto__', 'tile--1', 'tile-1.5', 'tile-816', 'tile-01'])(
    'does not draw an unrelated glyph for invalid icon %s',
    (icon) => {
        expect(isKenneyKeyboardIcon(icon)).toBe(false)
        const view = mount(KenneyInputPrompt, { props: { icon: icon as KenneyInputIcon } })
        expect(view.find('[data-input-icon]').exists()).toBe(false)
        view.unmount()
    }
)
