/** Keep native click for a normal tap so opening a menu can't also click through it.
 * Additional fingers (e.g. while steering) may have no click, so handle those directly. */
export function touchAction(action: () => void) {
    let secondaryId: number | undefined
    return {
        onPointerdown(event: PointerEvent) {
            secondaryId = undefined
            if (event.pointerType !== 'touch') return
            event.preventDefault()
            if (event.isPrimary) return
            secondaryId = event.pointerId
            action()
        },
        onClick(event: MouseEvent) {
            if ('pointerId' in event && event.pointerId === secondaryId) return
            action()
        },
    }
}
