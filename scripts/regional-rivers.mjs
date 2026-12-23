import { WORLD_DIRECTIONS } from '../contracts/src/world.ts'
import { seededRoll } from './generate-dungeon-encounters.mjs'
import { borderKey } from './regional-landscape.mjs'

const lakeOpeningDepth = 11

// Work along the river and measure depth from the bank nearest the exit.
// Only the two neighbouring maps determine a cross section at their seam.
export function riverChannel(ctx, id, seed, course, arms) {
    if (!course) return []
    const { width, height, at, water, reserved } = ctx
    const { side, previous, next, outlet } = course
    const { x, y } = WORLD_DIRECTIONS[side]
    const horizontal = x !== 0 // direction of the crossing
    const length = horizontal ? height : width
    const point = (t, d) => [
        x === 0 ? t : x < 0 ? d : width - 1 - d,
        y === 0 ? t : y < 0 ? d : height - 1 - d,
    ]
    const roll = seededRoll(`channel:${seed}:${id}`)
    function seam(other) {
        const pick = seededRoll(`river-bank:${seed}:${borderKey(id, other)}`)
        return 11 + pick(11)
    }
    const arm = arms.find((entry) => entry.direction === side)
    const axis = arm ? arm.start[horizontal ? 1 : 0] : length / 2
    const depth = 11 + roll(7)
    const radius = 2 + roll(2)
    const left =
        previous || outlet ? seam(previous ?? 'outlet') : lakeOpeningDepth
    const right = next || outlet ? seam(next ?? 'outlet') : lakeOpeningDepth
    const centres = channelProfile(
        { length, left, right, axis, side, depth, radius, horizontal },
        roll
    )
    function fill(t, near, far) {
        for (let d = near; d <= far; d++) water[at(...point(t, d))] = true
    }
    let begin = 0,
        end = length - 1
    if (!outlet && (!previous || !next)) {
        const join = riverLake(
            { length, axis, side, crossing: !!arm, start: !previous },
            seededRoll(`river-lake:${seed}:${id}`),
            fill
        )
        if (!previous) begin = join
        else end = join
        // Ease the channel towards the lake opening by at most one tile
        // per row. No sliver of land can separate the two water surfaces.
        for (let t = begin; t <= end; t++)
            centres[t] = Math.min(
                centres[t],
                lakeOpeningDepth + Math.abs(t - join)
            )
    }
    for (let t = begin; t <= end; t++) {
        const centre = centres[t]
        const r = t <= 3 || t >= length - 4 ? 2 : radius
        fill(t, centre - r, centre + r)
    }
    if (!arm) return []
    // Move the start of the bend inland so the approach is a single
    // straight, three-tile road all the way from the far bank to the exit.
    const inland = depth + radius + 3
    arm.start = point(axis, inland)
    for (let t = axis - 2; t <= axis + 2; t++)
        for (let d = 4; d <= inland + 2; d++)
            reserved[at(...point(t, d))] = true
    const [sx, sy] = point(axis - 1, depth + (x + y) * radius)
    const span = 2 * radius + 1
    return [
        {
            x: sx,
            y: sy,
            width: horizontal ? span : 3,
            height: horizontal ? 3 : span,
            horizontal,
        },
    ]
}

// Leave four dry rows at the edge and a channel between lake and bridge.
// With no crossing the lake can spread into the middle of the territory.
function riverLake({ length, axis, side, crossing, start }, roll, fill) {
    const reach = start ? axis : length - 1 - axis
    const edgeMargin = 5
    const bridgeMargin = 7
    const space = reach - edgeMargin - bridgeMargin
    const longest = crossing ? Math.min(16, Math.floor(space / 2)) : 17
    const minRadius = 10
    const radius = minRadius + roll(longest - minRadius + 1)
    const offset = crossing
        ? edgeMargin + radius + roll(space - 2 * radius + 1)
        : reach - 6 + roll(13)
    const centre = start ? offset : length - 1 - offset
    const phase = roll(628) / 100
    const breadth = crossing ? 7 + roll(2) : 8 + roll(2)
    const direction = start ? 1 : -1
    const neck = radius - 2
    for (let i = -radius; i <= neck; i++) {
        const t = centre + direction * i
        const u = i / radius
        // The ruins and their approaches sit closer to the southern bank.
        const distance = Math.min(
            Math.abs(t - 20),
            Math.abs(t - (length - 20)),
            side === 'south' ? Math.abs(t - 28) : Infinity
        )
        const limit = Math.min(20, 16 + Math.max(0, distance - 5))
        const depth = (4 + limit) / 2 + 1.25 * Math.sin(phase + 2.6 * u)
        const half =
            Math.sqrt(1 - u * u) * (breadth + 0.8 * Math.sin(phase - 6 * u))
        fill(
            t,
            Math.max(4, Math.round(depth - half)),
            Math.min(limit, Math.round(depth + half))
        )
    }
    return centre + direction * neck
}

function channelProfile(
    { length, left, right, axis, side, depth, radius, horizontal },
    roll
) {
    // Meander closer to the edge around the four ruin/chest clearings.
    const controls = [
        [3, left],
        [20, 10 + roll(3)],
        [axis - 4, depth],
        [axis + 4, depth],
        [length - 20, 10 + roll(3)],
        [length - 4, right],
    ]
    const wave = roll(628) / 100
    const centres = []
    for (let t = 0; t < length; t++) {
        const i = controls.findIndex(([pos]) => pos >= t)
        let centre
        if (i < 1) centre = i === 0 ? left : right
        else {
            const [a, u] = controls[i - 1]
            const [b, v] = controls[i]
            const f = (t - a) / (b - a)
            const bend = 6 * Math.sin(wave + t / 8) * Math.sin(Math.PI * f)
            centre = Math.round(u + (v - u) * f * f * (3 - 2 * f) + bend)
        }
        if (Math.abs(t - axis) <= 4) centre = depth
        let limit = side === 'north' && t >= 29 && t <= 69 ? 17 : 23
        if (
            Math.min(Math.abs(t - 20), Math.abs(t - (horizontal ? 60 : 74))) <=
                7 ||
            (side === 'south' && Math.abs(t - 28) <= 5)
        )
            limit = 12
        if (side === 'west' && Math.abs(t - 28) <= 5)
            limit = Math.min(limit, 20)
        // Pin both seams and the full width of the crossing while smoothing.
        centres.push(
            Math.max(
                8 + radius,
                left - Math.max(0, t - 3),
                right - Math.max(0, length - 4 - t),
                depth - Math.max(0, Math.abs(t - axis) - 3),
                Math.min(limit, centre)
            )
        )
    }
    // A bend must never jump over a column of dry land. Limit the
    // gradient on both slopes, preserving the shallowest clearances.
    for (let t = 1; t < length; t++)
        centres[t] = Math.min(centres[t], centres[t - 1] + 1)
    for (let t = length - 2; t >= 0; t--)
        centres[t] = Math.min(centres[t], centres[t + 1] + 1)
    return centres
}
