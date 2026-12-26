import { type InjectionKey, onScopeDispose, provide } from 'vue'

import { isTextEntry } from '@/game/ui/keyboardOwnership'
import { reservedShortcut } from '@/shared/lib/input'

export const chestOpeningKey: InjectionKey<(chestId: string) => number | undefined> =
    Symbol('chestOpeningKey')

// The opening keydown is handled by the world or its action menu. The dialog
// only mounts after the server confirms the requested container.
export function provideChestOpeningKey() {
    let pressedAt: number | undefined
    let requestedId: string | undefined
    function cancel(): void {
        pressedAt = undefined
        requestedId = undefined
    }
    function keydown(event: KeyboardEvent): void {
        if (event.repeat) return
        cancel()
        if (event.code === 'KeyF' && !reservedShortcut(event) && !isTextEntry(event.target))
            pressedAt = performance.now()
    }
    function keyup(event: KeyboardEvent): void {
        if (event.code === 'KeyF') cancel()
    }

    const controller = new AbortController()
    const { signal } = controller
    window.addEventListener('keydown', keydown, { capture: true, signal })
    window.addEventListener('keyup', keyup, { capture: true, signal })
    window.addEventListener('pointerdown', cancel, { capture: true, signal })
    window.addEventListener('blur', cancel, { signal })
    document.addEventListener('visibilitychange', cancel, { signal })
    onScopeDispose(() => controller.abort())

    provide(chestOpeningKey, (id) => {
        const start = id === requestedId ? pressedAt : undefined
        cancel()
        return start
    })
    return {
        request(id: string) {
            requestedId = id
        },
        cancel,
    }
}
