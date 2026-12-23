import { type NavigationDirection, navigationDirection } from '@/shared/lib/input'

import { activateFocusedButton } from './uiKeyboard'

function bagColumns(panel: HTMLElement) {
    return Number(getComputedStyle(panel).getPropertyValue('--inventory-columns')) || 10
}
const bagSlots = '.inventory-slot'
const equipmentSlots = '.equipment-slot'

export function inventoryKey(
    event: KeyboardEvent,
    panel: HTMLElement | undefined,
    close: () => void,
    onSlotChange: (fromActions: boolean) => void
): void {
    if (event.code === 'Escape' || event.key === 'Escape') {
        event.preventDefault()
        close()
        return
    }
    if (activateFocusedButton(event, panel)) return
    const direction = navigationDirection(event)
    if (!direction || !panel) return
    event.preventDefault()
    const current = panel.querySelector<HTMLButtonElement>('button:focus')
    const next = inventoryNeighbor(panel, current, direction)
    if (!next || next === current) return
    next.focus()
    if (next.matches(bagSlots) && document.activeElement === next)
        onSlotChange(current?.closest('.inventory-actions') != null)
}

function inventoryNeighbor(
    panel: HTMLElement,
    current: HTMLButtonElement | null,
    direction: NavigationDirection
): HTMLButtonElement | undefined {
    if (current?.matches(bagSlots)) return bagNeighbor(panel, current, direction)
    if (current?.matches(equipmentSlots)) return equipmentNeighbor(panel, current, direction)
    if (current?.closest('.equipment-actions'))
        return (
            panel.querySelector<HTMLButtonElement>('.equipment-slot[aria-pressed=true]') ??
            undefined
        )
    if (current?.closest('.inventory-actions')) return actionNeighbor(panel, current, direction)
    return selectedBagCell(panel)
}

function bagNeighbor(
    panel: HTMLElement,
    current: HTMLButtonElement,
    direction: NavigationDirection
): HTMLButtonElement | undefined {
    const slots = buttonsIn(panel, bagSlots)
    const index = slots.indexOf(current)
    const columns = bagColumns(panel)
    const step = { left: -1, right: 1, up: -columns, down: columns }
    if (columns < 10 && direction === 'up' && index < columns) {
        return buttonsIn(panel, equipmentSlots)[index < columns / 2 ? 4 : 5]
    }
    if (direction === 'left' && index % columns === 0) {
        const equipment = buttonsIn(panel, equipmentSlots)
        const row = Math.floor(index / columns)
        const equipmentSlot = equipment[Math.min(row * 2 + 1, equipment.length - 1)]
        if (equipmentSlot) return equipmentSlot
    }
    return wrappedNeighbor(slots, index, step[direction])
}

function equipmentNeighbor(
    panel: HTMLElement,
    current: HTMLButtonElement,
    direction: NavigationDirection
): HTMLButtonElement | undefined {
    const equipment = buttonsIn(panel, equipmentSlots)
    const index = equipment.indexOf(current)
    const columns = bagColumns(panel)
    if (columns < 10 && direction === 'down' && index >= 4)
        return buttonsIn(panel, bagSlots)[index === 4 ? 0 : columns - 1]
    if (direction === 'right' && index % 2 === 1)
        return buttonsIn(panel, bagSlots)[Math.floor(index / 2) * columns]
    if (direction === 'up' || direction === 'down')
        return wrappedNeighbor(equipment, index, direction === 'up' ? -2 : 2)
    return equipment[index + (direction === 'left' ? -1 : 1)]
}

function actionNeighbor(
    panel: HTMLElement,
    current: HTMLButtonElement,
    direction: NavigationDirection
): HTMLButtonElement | undefined {
    if (direction === 'left' || direction === 'right') {
        const slots = buttonsIn(panel, '.inventory-hotbar-slots button:not(:disabled)')
        const index = slots.indexOf(current)
        return index < 0 ? undefined : wrappedNeighbor(slots, index, direction === 'left' ? -1 : 1)
    }
    const actions = buttonsIn(panel, '.inventory-actions button:not(:disabled)')
    const index = actions.indexOf(current)
    if (direction === 'up' && index === 0) return selectedBagCell(panel)
    return wrappedNeighbor(actions, index, direction === 'up' ? -1 : 1)
}

function selectedBagCell(panel: HTMLElement): HTMLButtonElement | undefined {
    return (
        panel.querySelector<HTMLButtonElement>('.inventory-slot--selected') ??
        panel.querySelector<HTMLButtonElement>(bagSlots) ??
        undefined
    )
}

function buttonsIn(panel: HTMLElement, selector: string): HTMLButtonElement[] {
    return Array.from(panel.querySelectorAll<HTMLButtonElement>(selector))
}

function wrappedNeighbor(
    buttons: HTMLButtonElement[],
    index: number,
    step: number
): HTMLButtonElement | undefined {
    return buttons[(index + step + buttons.length) % buttons.length]
}
