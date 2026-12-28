import type { CartographySurfaceDrawing, Vector2 } from '@my-game-ratata/contracts'

// Follow the exposed sides of the tiles clockwise. A vertex at a diagonal
// contact can have two exits. Turn right there to keep the islands separate.
export function contours({ width }: CartographySurfaceDrawing, cells: readonly number[]) {
    const stride = width + 1
    const occupied = new Set(cells)
    const edges = new Map<number, number[]>()
    function add(from: number, to: number) {
        const exits = edges.get(from)
        if (exits) exits.push(to)
        else edges.set(from, [to])
    }
    for (const cell of occupied) {
        const x = cell % width
        const corner = cell + Math.floor(cell / width)
        if (!occupied.has(cell - width)) add(corner, corner + 1)
        if (x === width - 1 || !occupied.has(cell + 1)) add(corner + 1, corner + stride + 1)
        if (!occupied.has(cell + width)) add(corner + stride + 1, corner + stride)
        if (x === 0 || !occupied.has(cell - 1)) add(corner + stride, corner)
    }
    const rings: Vector2[][] = []
    const rightTurn = new Map([
        [0, 0], // Either exit is valid at the start of a ring.
        [1, stride],
        [stride, -1],
        [-1, -stride],
        [-stride, 1],
    ])
    while (edges.size) {
        const start = edges.keys().next().value!
        let current = start
        let previous = start
        const points: Vector2[] = []
        do {
            points.push({ x: current % stride, y: Math.floor(current / stride) })
            const exits = edges.get(current)!
            const turn = rightTurn.get(current - previous)
            const next = exits.splice(exits[1] === current + turn! ? 1 : 0, 1)[0]!
            if (!exits.length) edges.delete(current)
            previous = current
            current = next
        } while (current !== start)
        rings.push(points)
    }
    return rings
}

function midpoint(a: Vector2, b: Vector2): Vector2 {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

// Round off the tile staircase, pinning the two banks at every map exit.
// The wash includes the edge of the sheet, but the pen never inks across it.
export function terrainPaths(drawing: CartographySurfaceDrawing, cells: readonly number[]) {
    const { width, height } = drawing
    const edge = ({ x, y }: Vector2) => x === 0 || y === 0 || x === width || y === height
    const wash = new Path2D()
    const outline = new Path2D()
    for (const ring of contours(drawing, cells)) {
        const n = ring.length
        const at = (i: number) => ring[(i + n) % n]!
        const points = ring.map((point, i) => {
            if (edge(point)) return point
            const adjacent = midpoint(at(i - 1), at(i + 1))
            if (width < 60 || n < 12) return midpoint(point, adjacent)
            const nearby = midpoint(at(i - 2), at(i + 2))
            return midpoint(adjacent, midpoint(nearby, point))
        })
        function joint(p: Vector2, next: Vector2) {
            return edge(p) ? p : edge(next) ? next : midpoint(p, next)
        }
        const from = joint(points[n - 1]!, points[0]!)
        wash.moveTo(from.x, from.y)
        outline.moveTo(from.x, from.y)
        for (const [i, p] of points.entries()) {
            const next = points[(i + 1) % n]!
            const to = joint(p, next)
            if (edge(p)) {
                wash.lineTo(to.x, to.y)
                outline.moveTo(to.x, to.y)
            } else {
                wash.quadraticCurveTo(p.x, p.y, to.x, to.y)
                outline.quadraticCurveTo(p.x, p.y, to.x, to.y)
            }
        }
        wash.closePath()
    }
    return { wash, outline }
}
