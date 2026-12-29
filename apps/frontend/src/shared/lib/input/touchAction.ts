import { onScopeDispose } from 'vue'

/** A normal tap uses native click. During multi-touch the browser may omit it for either thumb. */
export function touchAction(action: () => void) {
    let handled: number | undefined
    let press: AbortController | undefined
    onScopeDispose(() => press?.abort(), true)

    function activate(pointerId: number) {
        handled = pointerId
        action()
    }

    return {
        onPointerdown(event: PointerEvent) {
            handled = undefined
            if (event.pointerType !== 'touch') return
            event.preventDefault()
            const button = event.currentTarget
            if (button instanceof HTMLElement && button.matches(':disabled')) return
            if (!event.isPrimary) {
                activate(event.pointerId)
            } else if (button instanceof HTMLElement) {
                press?.abort()
                press = watchPrimaryTap(button, event.pointerId, activate)
            }
        },
        onClick(event: MouseEvent) {
            // Older WebKit sends a MouseEvent without a pointer ID. A new press
            // resets handled above, and keyboard clicks have a count of zero.
            if (
                handled !== undefined &&
                ('pointerId' in event ? event.pointerId === handled : event.detail > 0)
            ) {
                handled = undefined
                return
            }
            action()
        },
    }
}

// Only listen while the first finger is down. The other finger may land on the
// stick, which stops propagation, and may lift before the original button does.
function watchPrimaryTap(button: HTMLElement, id: number, activate: (id: number) => void) {
    const press = new AbortController()
    const options = { capture: true, signal: press.signal }
    let overlapped = false
    function overlap(event: PointerEvent) {
        if (event.pointerType === 'touch' && event.pointerId !== id) overlapped = true
    }
    function finish(event: PointerEvent) {
        if (event.pointerId !== id) return
        press.abort()
        if (event.type !== 'pointerup' || !overlapped || button.matches(':disabled')) return
        if (!event.composedPath().includes(button)) return
        const { left, right, top, bottom } = button.getBoundingClientRect()
        const { clientX: x, clientY: y } = event
        if (x >= left && x <= right && y >= top && y <= bottom) activate(id)
    }
    window.addEventListener('pointerdown', overlap, options)
    window.addEventListener('pointerup', finish, options)
    window.addEventListener('pointercancel', finish, options)
    window.addEventListener('lostpointercapture', finish, options)
    window.addEventListener('blur', () => press.abort(), options)
    return press
}
