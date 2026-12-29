import { expect, it, onTestFinished, vi } from 'vitest'

import { touchAction } from './touchAction'

it('waits for click on a first tap and handles the other thumb exactly once', () => {
    const activate = vi.fn<() => void>()
    const handlers = touchAction(activate)
    const primary = { pointerType: 'touch', isPrimary: true, pointerId: 7 }
    const secondary = { ...primary, isPrimary: false, pointerId: 8 }
    handlers.onPointerdown(new PointerEvent('pointerdown', primary))
    expect(activate).not.toHaveBeenCalled()
    handlers.onClick(new PointerEvent('click', primary))
    expect(activate).toHaveBeenCalledTimes(1)
    handlers.onPointerdown(new PointerEvent('pointerdown', secondary))
    expect(activate).toHaveBeenCalledTimes(2)
    handlers.onClick(new PointerEvent('click', secondary))
    expect(activate).toHaveBeenCalledTimes(2)
    handlers.onClick(new MouseEvent('click'))
    expect(activate).toHaveBeenCalledTimes(3)
})

it('ignores a legacy click after each secondary tap without debouncing the next tap', () => {
    const activate = vi.fn<() => void>()
    const handlers = touchAction(activate)
    for (const pointerId of [8, 9]) {
        handlers.onPointerdown(
            new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: false, pointerId })
        )
        handlers.onClick(new MouseEvent('click', { detail: 1 }))
    }
    expect(activate).toHaveBeenCalledTimes(2)
})

it('keeps keyboard and mouse clicks when no follow-up click arrives', () => {
    const activate = vi.fn<() => void>()
    const handlers = touchAction(activate)
    handlers.onPointerdown(
        new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: false, pointerId: 8 })
    )
    handlers.onClick(new MouseEvent('click', { detail: 0 }))
    handlers.onPointerdown(new PointerEvent('pointerdown', { pointerType: 'mouse' }))
    handlers.onClick(new MouseEvent('click', { detail: 1 }))
    expect(activate).toHaveBeenCalledTimes(3)
})

function overlappingTaps() {
    const activate = vi.fn<() => void>()
    const handlers = touchAction(activate)
    const button = document.createElement('button')
    document.body.append(button)
    onTestFinished(() => button.remove())
    button.getBoundingClientRect = () => new DOMRect(0, 0, 50, 50)
    button.addEventListener('pointerdown', handlers.onPointerdown)
    button.addEventListener('click', handlers.onClick)
    const first = (type: string, clientX = 25) =>
        button.dispatchEvent(
            new PointerEvent(type, {
                bubbles: true,
                pointerId: 7,
                isPrimary: true,
                pointerType: 'touch',
                clientX,
                clientY: 25,
            })
        )
    first('pointerdown')
    document.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 8 })
    )
    return { activate, first, button }
}

it('fires once when a second finger overlaps a primary tap even without a browser click', () => {
    const { activate, first } = overlappingTaps()
    expect(activate).not.toHaveBeenCalled()
    first('pointerup')
    expect(activate).toHaveBeenCalledTimes(1)
    first('click')
    expect(activate).toHaveBeenCalledTimes(1)
    first('pointerdown')
    first('pointerup')
    expect(activate).toHaveBeenCalledTimes(1)
    first('click')
    expect(activate).toHaveBeenCalledTimes(2)
})

it('ignores a legacy click after an overlapping primary tap and accepts a fresh single tap', () => {
    const { activate, first, button } = overlappingTaps()
    first('pointerup')
    button.dispatchEvent(new MouseEvent('click', { detail: 1 }))
    expect(activate).toHaveBeenCalledTimes(1)
    first('pointerdown')
    first('pointerup')
    button.dispatchEvent(new MouseEvent('click', { detail: 2 }))
    expect(activate).toHaveBeenCalledTimes(2)
})

it.each(['pointercancel', 'blur', 'outside', 'disabled'])(
    'does not fire a cancelled overlapping tap after %s',
    (reason) => {
        const { activate, first, button } = overlappingTaps()
        if (reason === 'pointercancel') first('pointercancel')
        if (reason === 'blur') window.dispatchEvent(new Event('blur'))
        if (reason === 'disabled') button.disabled = true
        first('pointerup', reason === 'outside' ? 100 : 25)
        expect(activate).not.toHaveBeenCalled()
    }
)
