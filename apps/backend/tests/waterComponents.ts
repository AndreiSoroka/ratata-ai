/** Follow adjacent wet tiles without wrapping between rows or crossing diagonals. */
export function waterComponents(width: number, cells: Iterable<number>) {
    const remaining = new Set(cells)
    const bodies: Array<Set<number>> = []
    for (const start of remaining) {
        remaining.delete(start)
        const body = new Set([start])
        for (const cell of body) {
            const x = cell % width
            const neighbors = [cell - width, cell + width]
            if (x > 0) {
                neighbors.push(cell - 1)
            }
            if (x < width - 1) {
                neighbors.push(cell + 1)
            }
            for (const next of neighbors) {
                if (remaining.delete(next)) {
                    body.add(next)
                }
            }
        }
        bodies.push(body)
    }
    return bodies
}
