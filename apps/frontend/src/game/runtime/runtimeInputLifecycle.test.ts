import type { Engine, PointerEvent } from 'excalibur'
import { expect, it, vi } from 'vitest'

import { installRuntimeInputs } from './runtimeInputLifecycle'

it('accepts a primary touch after mouse input and ignores additional fingers', () => {
    const on = vi.fn<(name: string, handler: (event: PointerEvent) => void) => void>()
    const off = vi.fn<() => void>()
    const engine = { input: { pointers: { on, off } } } as unknown as Engine
    const pointer = vi.fn<(event: PointerEvent) => void>()
    const remove = installRuntimeInputs(engine, document.createElement('canvas'), {
        keyDown: vi.fn<() => void>(),
        keyUp: vi.fn<() => void>(),
        release: vi.fn<() => void>(),
        pointer,
    })
    const [name, down] = on.mock.calls[0]!
    try {
        expect(name).toBe('down')
        const input = (pointerId: number, isPrimary: boolean) =>
            down({ pointerId, nativeEvent: { isPrimary } } as unknown as PointerEvent)
        input(0, true)
        input(1, true)
        input(2, false)
        expect(pointer.mock.calls.map(([event]) => event.pointerId)).toEqual([0, 1])
    } finally {
        remove()
    }
    expect(off).toHaveBeenCalledWith('down', down)
})
