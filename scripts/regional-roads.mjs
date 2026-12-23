import {
    ABANDONED_FARM_LOCATION_ID,
    FARM_LOCATION_ID,
} from '../contracts/src/farms.ts'
import {
    CENTER_LOCATION_ID,
    WORLD_DIRECTIONS,
    WORLD_LOCATION_DEFINITIONS,
    worldLocationNeighbor,
} from '../contracts/src/world.ts'
import { borderKey, endKey } from './regional-landscape.mjs'
import { seededRoll } from './generate-dungeon-encounters.mjs'

const maxOffset = 6
const apron = 5 // One tile of shoulder around the centreline leaves four straight rows.
const styles = ['crossroads', 'junctions', 'bypass']

// Deal out all three layouts, even when individual maps are exported in isolation.
export function roadStyle(id, seed) {
    const order = WORLD_LOCATION_DEFINITIONS.filter(
        (location) => location.id !== CENTER_LOCATION_ID
    ).map((location) => ({
        id: location.id,
        rank: seededRoll(`roads:${seed}:layout:${location.id}`)(2 ** 32),
    }))
    order.sort((a, b) => a.rank - b.rank)
    return styles[order.findIndex((entry) => entry.id === id) % styles.length]
}

function approach(id, seed, direction, width, height, { roads, ends }) {
    const neighbor = worldLocationNeighbor(id, direction)
    const key = neighbor ? borderKey(id, neighbor.id) : endKey(id, direction)
    if (!(neighbor ? roads : ends).has(key)) return
    const offset =
        id === CENTER_LOCATION_ID || neighbor?.id === CENTER_LOCATION_ID
            ? 0
            : seededRoll(`roads:${seed}:edge:${key}`)(2 * maxOffset + 1) -
              maxOffset
    const { x, y } = WORLD_DIRECTIONS[direction]
    const point = (inset) => [
        x === 0
            ? Math.floor(width / 2) + offset
            : x < 0
              ? inset
              : width - 1 - inset,
        y === 0
            ? Math.floor(height / 2) + offset
            : y < 0
              ? inset
              : height - 1 - inset,
    ]
    const start = point(apron)
    return {
        direction,
        start,
        end: neighbor && point(0),
        sign: { x: start[0] - 3 * Math.abs(y), y: start[1] - 3 * Math.abs(x) },
    }
}

// The route planner works with centre points. Expand shorelines and occupied
// plots once so even the outside of a bend stays clear.
function exclusions({ width, height, at, water }, id, arms) {
    const blocked = new Uint8Array(width * height)
    function exclude(x, y, right = x, bottom = y) {
        for (let row = y - 1; row <= bottom + 1; row++)
            if (row >= 0 && row < height)
                blocked.fill(
                    1,
                    at(Math.max(0, x - 1), row),
                    at(Math.min(width, right + 2), row)
                )
    }
    for (let i = 0; i < water.length; i++) {
        if (water[i]) exclude(i % width, Math.floor(i / width))
    }
    for (const { sign } of arms) exclude(sign.x, sign.y)
    if (id === FARM_LOCATION_ID) exclude(19, 43, 38, 53)
    if (id === ABANDONED_FARM_LOCATION_ID) exclude(37, 47, 45, 57)
    // Storage at the camp is placed after the terrain pass.
    exclude(40, 43, 41, 43)
    exclude(40, 46)
    exclude(44, 36)
    exclude(55, 35, 55, 36)
    return (x, y) =>
        x >= apron &&
        y >= apron &&
        x < width - apron &&
        y < height - apron &&
        !blocked[at(x, y)]
}

// Only used when even the straight route would cross a pond or a building.
function detour([sx, sy], [tx, ty], { at, width, height }, clear) {
    if (!clear(sx, sy) || !clear(tx, ty))
        throw new Error(`Blocked road endpoint from ${sx},${sy} to ${tx},${ty}`)
    const start = at(sx, sy)
    const goal = at(tx, ty)
    const parents = new Int32Array(width * height).fill(-1)
    parents[start] = start
    const queue = [start]
    for (const cell of queue) {
        if (cell === goal) break
        const x = cell % width
        const y = Math.floor(cell / width)
        for (const { x: dx, y: dy } of steps) {
            const next = at(x + dx, y + dy)
            if (parents[next] !== -1 || !clear(x + dx, y + dy)) continue
            parents[next] = cell
            queue.push(next)
        }
    }
    if (parents[goal] === -1)
        throw new Error(`No road from ${sx},${sy} to ${tx},${ty}`)
    const points = []
    for (let i = goal; i !== start; i = parents[i])
        points.push([i % width, Math.floor(i / width)])
    points.push([sx, sy])
    // Pull tight across visible sections to avoid following the grid round a bend.
    const path = []
    for (let i = 0; i < points.length - 1;) {
        let j = points.length - 1
        let segment
        do {
            segment = arc(points[i], points[j], 0)
            if (segment.every(([x, y]) => clear(x, y))) break
            j--
        } while (j > i)
        path.push(...segment)
        i = j
    }
    return path
}

const steps = Object.values(WORLD_DIRECTIONS)

// A shallow quadratic arc, sampled densely enough for adjacent tile stamps.
function arc([x, y], [u, v], bend) {
    const dx = u - x,
        dy = v - y
    const length = Math.max(1, Math.hypot(dx, dy))
    bend = Math.sign(bend) * Math.min(Math.abs(bend), length / 4)
    const count = Math.ceil(2 * length + 4 * Math.abs(bend))
    const result = []
    for (let i = 0; i <= count; i++) {
        const t = i / count
        const shift = (4 * t * (1 - t) * bend) / length
        const px = Math.round(x + t * dx - dy * shift)
        const py = Math.round(y + t * dy + dx * shift)
        const last = result.at(-1)
        if (!last || px !== last[0] || py !== last[1]) result.push([px, py])
    }
    return result
}

export function roadApproaches({ width, height }, id, seed, plan) {
    return Object.keys(WORLD_DIRECTIONS)
        .map((direction) => approach(id, seed, direction, width, height, plan))
        .filter(Boolean)
}

export function regionalRoads(ctx, id, seed, arms) {
    const { width, height, at, roads, reserved } = ctx
    const signs = Object.fromEntries(
        arms.map(({ direction, sign }) => [direction, sign])
    )
    if (id === CENTER_LOCATION_ID) return signs

    const roll = seededRoll(`roads:${seed}:interior:${id}`)
    const clear = exclusions(ctx, id, arms)
    const trunk = []
    function paint(points, kind = 'road') {
        for (const [x, y] of points) {
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    if (
                        x + dx < 0 ||
                        y + dy < 0 ||
                        x + dx >= width ||
                        y + dy >= height
                    )
                        continue
                    const i = at(x + dx, y + dy)
                    reserved[i] = true
                    if (
                        Math.abs(dx) <= 1 &&
                        Math.abs(dy) <= 1 &&
                        (kind === 'road' ||
                            (kind === 'trail' && dx >= 0 && dy >= 0))
                    )
                        roads[i] = true
                }
            }
        }
    }

    function connect(a, b, kind = 'road') {
        const bend = (roll(2) ? 1 : -1) * (2 + roll(5))
        let path
        for (const shift of [bend, -bend, bend / 2, 0]) {
            const points = arc(a, b, shift)
            if (points.every(([x, y]) => clear(x, y))) {
                path = points
                break
            }
        }
        path ??= detour(a, b, ctx, clear)
        paint(path, kind)
        if (kind === 'road') trunk.push(...path)
    }

    const { north, south, east, west } = Object.fromEntries(
        arms.map(({ direction, start }) => [direction, start])
    )
    for (const { start, end, sign } of arms) {
        if (end) paint(arc(start, end, 0))
        reserved[at(sign.x, sign.y)] = true
    }
    const camp = [48, 40]
    const style = roadStyle(id, seed)
    if (arms.length === 1) {
        connect(arms[0].start, camp)
    } else if (arms.length === 2) {
        // With only two arms the route can cut a corner or skirt the camp.
        const [a, b] = arms.map((arm) => arm.start)
        const elbow = [
            Math.round((a[0] + b[0] + 48) / 3),
            Math.round((a[1] + b[1] + 40) / 3),
        ]
        if (clear(...elbow) && roll(2)) {
            connect(a, elbow)
            connect(elbow, b)
        } else connect(a, b)
    } else if (style === 'bypass') {
        // Run north of camp and turn south beyond it. Camp has its own spur.
        const fork = [40 + roll(10), 23 + roll(6)]
        const turn = [60 + roll(6), 25 + roll(6)]
        if (west) connect(west, fork)
        if (north) connect(north, fork)
        connect(fork, turn)
        if (east) connect(turn, east)
        if (south) {
            const lower = [60 + roll(7), 49 + roll(7)]
            connect(turn, lower)
            connect(lower, south)
        }
        connect(fork, camp, 'trail')
    } else if (style === 'junctions') {
        const first = [32 + roll(6), 36 + roll(6)]
        const second = [59 + roll(6), 37 + roll(9)]
        if (west) connect(west, first)
        connect(first, second)
        if (east) connect(second, east)
        const reverse = !east ? !!north : !west ? !north : roll(2) === 0
        if (north) connect(north, reverse ? second : first)
        if (south) connect(south, reverse ? first : second)
    } else {
        const hub = [46 + roll(8), 34 + roll(11)]
        for (const { start } of arms) connect(start, hub)
    }

    // Branch off different parts of the trunk rather than repeating four elbows.
    function spur(target, spread, kind = 'trail') {
        const candidates = trunk.filter(
            ([x, y]) => x >= 10 && y >= 10 && x < width - 10 && y < height - 10
        )
        // A tight bend around a lake may stay in the outer ten rows.
        if (!candidates.length) candidates.push(...trunk)
        const distance = ([x, y]) => (x - target[0]) ** 2 + (y - target[1]) ** 2
        candidates.sort((a, b) => distance(a) - distance(b))
        if (distance(candidates[0]) > 0)
            connect(
                candidates[roll(Math.min(spread, candidates.length))],
                target,
                kind
            )
    }
    if (arms.length === 2 || style !== 'bypass') spur(camp, 3)
    if (id === FARM_LOCATION_ID) spur([30, 40], 5)
    if (id === ABANDONED_FARM_LOCATION_ID) spur([47, 54], 5)
    // Reserve walkable clearings for every chest. Only some see enough
    // traffic to wear a visible path into the ground.
    const corners = [
        [20, 20],
        [74, 20],
        [20, 60],
        [74, 60],
    ]
        .map((point) => ({ point, rank: roll(2 ** 32) }))
        .sort((a, b) => a.rank - b.rank)
    const trails = roll(3)
    for (const [index, { point }] of corners.entries())
        spur(point, 40, index < trails ? 'trail' : 'clearing')
    return signs
}
