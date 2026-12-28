import type { Vector2 } from '@my-game-ratata/contracts'
import { onBeforeUnmount, onMounted, ref } from 'vue'

import { worldPointerBlocked } from '@/game/ui/keyboardOwnership'

const idle = { x: 0, y: 0 }

// Match WASD diagonals. A little hysteresis keeps a resting thumb from toggling movement.
export function stickAxis({ x, y }: Vector2, moving: boolean): Vector2 {
    if (Math.hypot(x, y) < (moving ? 5 : 9)) return idle
    const diagonal = Math.SQRT2 - 1
    return {
        x: Math.abs(x) > Math.abs(y) * diagonal ? Math.sign(x) : 0,
        y: Math.abs(y) > Math.abs(x) * diagonal ? Math.sign(y) : 0,
    }
}

export function useTouchStick(move: (axis: Vector2, starting: boolean) => void) {
    const thumb = ref(idle)
    const offset = ref(idle)
    const active = ref(false)
    let axis = idle
    let grip: { id: number; element: HTMLElement; x: number; y: number; radius: number } | undefined

    function start(event: PointerEvent): boolean {
        const element = event.currentTarget
        if (
            grip ||
            event.button !== 0 ||
            !(element instanceof HTMLElement) ||
            worldPointerBlocked()
        )
            return false
        element.setPointerCapture(event.pointerId)
        const { left, top, width } = element.getBoundingClientRect()
        const { clientX: x, clientY: y } = event
        grip = { element, id: event.pointerId, x, y, radius: width / 4 }
        offset.value = { x: x - left - width / 2, y: y - top - width / 2 }
        active.value = true
        return true
    }

    function update(event: PointerEvent) {
        if (!grip || grip.id !== event.pointerId) return
        const delta = { x: event.clientX - grip.x, y: event.clientY - grip.y }
        thumb.value = { x: delta.x / grip.radius, y: delta.y / grip.radius }
        const next = stickAxis(delta, axis !== idle)
        if (next.x === axis.x && next.y === axis.y) return
        const starting = axis === idle
        axis = next
        move(next, starting)
    }

    function reset() {
        if (!grip) return
        const { element, id } = grip
        grip = undefined
        active.value = false
        thumb.value = offset.value = idle
        if (element.hasPointerCapture(id)) element.releasePointerCapture(id)
        if (axis !== idle) move(idle, false)
        axis = idle
    }

    function end(event: PointerEvent) {
        if (grip?.id === event.pointerId) reset()
    }

    onMounted(() => window.addEventListener('resize', reset))
    onBeforeUnmount(() => {
        window.removeEventListener('resize', reset)
        reset()
    })
    return { thumb, offset, active, start, update, end, reset }
}
