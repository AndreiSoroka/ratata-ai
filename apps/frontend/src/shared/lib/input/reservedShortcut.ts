/** Leave system shortcuts, composition and already handled events to their owners. */
export function reservedShortcut(event: KeyboardEvent): boolean {
    return (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
    )
}
