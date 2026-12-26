import { inject, onScopeDispose, type Ref, ref, watch } from 'vue'

import { isUiAvailable, reservedShortcut } from '@/shared/lib/input'

import { chestOpeningKey } from './chestOpeningKey'

export const TAKE_ALL_HOLD_MS = 500

export function useChestTakeAll(
    panel: Ref<HTMLElement | undefined>,
    chestId: () => string,
    available: Ref<boolean>,
    takeAll: () => void
) {
    const openingKey = inject(chestOpeningKey, undefined)
    const remaining = ref<number>()
    let timer: number | undefined
    let deadline = 0
    let origin: HTMLElement | undefined
    let confirmOnRelease = false

    function cancel(): void {
        window.clearTimeout(timer)
        timer = undefined
        remaining.value = undefined
        origin = undefined
        confirmOnRelease = false
    }
    function finish(held: boolean): void {
        const target = origin
        const confirm = confirmOnRelease
        cancel()
        if (!target || target !== document.activeElement || !isUiAvailable(target)) return
        if (held) takeAll()
        else if (confirm && target instanceof HTMLButtonElement) target.click()
    }
    function start(openedAt?: number): void {
        const focused = document.activeElement
        if (!(focused instanceof HTMLElement) || !panel.value?.contains(focused)) return
        origin = focused
        confirmOnRelease = openedAt === undefined
        const now = performance.now()
        deadline = (openedAt ?? now) + TAKE_ALL_HOLD_MS
        remaining.value = Math.max(0, Math.ceil(deadline - now))
        timer = window.setTimeout(() => finish(true), remaining.value)
    }
    function onOpen(): void {
        const openedAt = openingKey?.(chestId())
        if (openedAt !== undefined && available.value) start(openedAt)
    }
    function keydown(event: KeyboardEvent): boolean {
        if (event.code !== 'KeyF' || reservedShortcut(event)) {
            cancel()
            return false
        }
        const action = document.activeElement?.getAttribute('data-dialog-action')
        if (!available.value || action === 'all' || action === 'close') return false
        event.preventDefault()
        if (!event.repeat && timer === undefined) start()
        return true
    }
    function keyup(event: KeyboardEvent): void {
        if (event.code !== 'KeyF' || timer === undefined) return
        if (reservedShortcut(event)) cancel()
        else finish(performance.now() >= deadline)
    }

    watch([chestId, available], cancel)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    onScopeDispose(() => {
        cancel()
        window.removeEventListener('blur', cancel)
        document.removeEventListener('visibilitychange', cancel)
    })
    return { onOpen, keydown, keyup, cancel, remaining }
}
