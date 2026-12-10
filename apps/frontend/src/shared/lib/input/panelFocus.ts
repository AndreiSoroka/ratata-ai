import { reservedShortcut } from './reservedShortcut'

type FocusTarget = HTMLElement | SVGElement
const controlSelector = 'button, input, select, textarea, summary, a[href], [tabindex]'

/** An available panel can own input even when it is not itself a Tab stop. */
export function isUiAvailable(element: FocusTarget): boolean {
    if (!element.isConnected || element.matches(':disabled, input[type="hidden"]')) return false
    if (element.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]'))
        return false
    for (let node: Element | null = element; node; node = node.parentElement) {
        if (
            node !== element &&
            node.matches('details:not([open])') &&
            !node.querySelector(':scope > summary')?.contains(element)
        )
            return false
        const style = getComputedStyle(node)
        if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.visibility === 'collapse'
        )
            return false
    }
    return true
}

export function focusableControls(panel: HTMLElement | undefined, selector = controlSelector) {
    return Array.from(panel?.querySelectorAll<FocusTarget>(selector) ?? []).filter(
        (control) => control.tabIndex >= 0 && isUiAvailable(control)
    )
}

export function cyclePanelFocus(
    event: KeyboardEvent,
    panel: HTMLElement | undefined,
    backwards: boolean,
    selector?: string
): boolean {
    if (reservedShortcut(event)) return false
    const controls = focusableControls(panel, selector)
    if (!controls.length) return false
    const current = controls.findIndex((control) => control === document.activeElement)
    const start = current < 0 && backwards ? 0 : current
    event.preventDefault()
    controls[(start + (backwards ? -1 : 1) + controls.length) % controls.length]?.focus()
    return true
}

export function trapPanelTab(event: KeyboardEvent, panel: HTMLElement | undefined): void {
    if ((event.code || event.key) !== 'Tab' || reservedShortcut(event)) return
    if (cyclePanelFocus(event, panel, event.shiftKey)) return
    if (panel && isUiAvailable(panel)) {
        event.preventDefault()
        panel.focus()
    }
}
