import { expect, it, vi } from 'vitest'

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
