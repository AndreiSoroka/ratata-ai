export interface Change {
    path: string
    before: unknown
    after: unknown
}

/** Use JSON Pointer paths so even keys containing dots or slashes are unambiguous. */
export function compareContexts(left: unknown, right: unknown) {
    const changes: Change[] = []
    function walk(before: unknown, after: unknown, path: string) {
        if (before === after) return
        if (
            before !== null &&
            after !== null &&
            typeof before === 'object' &&
            typeof after === 'object' &&
            Array.isArray(before) === Array.isArray(after)
        ) {
            for (const key of new Set([
                ...Object.keys(before),
                ...Object.keys(after),
            ])) {
                const escaped = key.replaceAll('~', '~0').replaceAll('/', '~1')
                walk(
                    Object.hasOwn(before, key)
                        ? (before as Record<string, unknown>)[key]
                        : undefined,
                    Object.hasOwn(after, key)
                        ? (after as Record<string, unknown>)[key]
                        : undefined,
                    path + '/' + escaped
                )
            }
        } else {
            changes.push({ path, before, after })
        }
    }
    walk(left, right, '')
    return changes
}
