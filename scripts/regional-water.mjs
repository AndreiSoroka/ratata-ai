import {
    WORLD_DIRECTIONS,
    worldLocationNeighbor,
} from '../contracts/src/world.ts'
import { seededRoll } from './generate-dungeon-encounters.mjs'
import { borderKey, defaultRoadSeed } from './regional-landscape.mjs'

// These banks have named interactions or authored shore encounters.
const northPools = new Set(['map-0-1', 'map-1-1', 'map-1-2', 'map-3-2'])
const westPools = new Set(['map-0-0', 'map-1-1', 'map-1-2', 'map-3-2'])

// Sample a single contour from both sides of each seam. The first four
// rows share a cross section so an arrival never skips over a sliver of land.
function borderLake({ width, height, at, water }, id, seed, { lakes, basin }) {
    const index = basin.indexOf(id)
    let offset
    let rx, ry
    let phase
    function across(n) {
        return n < 4 ? 0 : n - 3
    }
    if (index >= 0) {
        const roll = seededRoll(`shore:${seed}:${basin.join('/')}`)
        // Shift the centre as well as choosing a different four-map junction.
        // Leave the central crossings and the nearest ruins on dry land.
        const shiftX = roll(17) - 8
        const shiftY = roll(7) - 3
        rx = 31 + roll(4) - Math.abs(shiftX)
        ry = 11 + roll(2) - Math.abs(shiftY)
        phase = roll(628) / 100
        const left = index % 2 === 0
        const top = index < 2
        offset = (x, y) => [
            (left ? -across(width - 1 - x) : across(x)) - shiftX,
            (top ? -across(height - 1 - y) : across(y)) - shiftY,
        ]
    } else {
        for (const [side, { x: dx, y: dy }] of Object.entries(
            WORLD_DIRECTIONS
        )) {
            const neighbor = worldLocationNeighbor(id, side)
            if (!neighbor) continue
            const key = borderKey(id, neighbor.id)
            if (!lakes.has(key)) continue
            const pick = seededRoll(`shore:${seed}:${key}`)
            const length = dx ? height : width
            // N/E pools must stay separate from the shared lake on either map.
            const north = dy > 0 ? neighbor.id : id
            const west = dx < 0 ? neighbor.id : id
            const far =
                seed === defaultRoadSeed && dx && northPools.has(west)
                    ? true
                    : seed === defaultRoadSeed && dy && northPools.has(north)
                      ? false
                      : !!pick(2)
            const center =
                Math.floor(length * (far ? 0.75 : 0.25)) + pick(5) - 2
            rx = Math.min(
                center - 6,
                length - 7 - center,
                Math.abs(center - length / 2) - 5,
                9 + pick(9)
            )
            ry = 7 + pick(5)
            phase = pick(628) / 100
            offset = (x, y) => [
                (dx ? y : x) - center,
                dx > 0
                    ? -across(width - 1 - x)
                    : dx < 0
                      ? across(x)
                      : dy > 0
                        ? -across(height - 1 - y)
                        : across(y),
            ]
            break
        }
    }
    if (!offset) return
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const [u, v] = offset(x, y)
            if (Math.abs(u) > rx || Math.abs(v) > ry) continue
            const angle = Math.atan2(v / ry, u / rx)
            const radius =
                0.82 +
                0.12 * Math.sin(3 * angle + phase) +
                0.06 * Math.sin(5 * angle - phase)
            if ((u / rx) ** 2 + (v / ry) ** 2 <= radius ** 2)
                water[at(x, y)] = true
        }
}

export function regionalWater(ctx, definition, seed, plan, lakeRadius) {
    if (!lakeRadius) return
    const { id } = definition
    const { width, height, at, water, reserved, solid } = ctx
    borderLake(ctx, id, seed, plan)
    // Keep established drinking spots and their precise interaction footprints.
    function pool(cx, cy, stretch) {
        for (let y = 4; y < height - 4; y++)
            for (let x = 4; x < width - 4; x++) {
                if (cx === 24 && (x > 25 || Math.abs(y - 40) <= 2)) continue
                if (
                    !reserved[at(x, y)] &&
                    ((x - cx) / (lakeRadius * stretch)) ** 2 +
                        ((y - cy) / lakeRadius) ** 2 <
                        1
                )
                    water[at(x, y)] = true
            }
    }
    const authored = seed === defaultRoadSeed
    if (authored && northPools.has(id)) pool(73, 11, 1)
    if (authored && westPools.has(id)) pool(24, 43, 1.4)
    if (authored && ['map-1-2', 'map-3-2'].includes(id)) pool(14, 68, 0.8)
    else {
        const roll = seededRoll(`ponds:${seed}:${id}`)
        // One small drinking pool, then occasional larger ponds. Only accept
        // whole footprints. Leave the central routes and farm sites clear.
        const count = lakeRadius >= 8 ? 3 : 1 + roll(3)
        for (let n = 0; n < count; n++) {
            for (let attempt = 0; attempt <= 80; attempt++) {
                // A guaranteed open site when random candidates all overlap.
                if (attempt === 80) {
                    if (n === 0)
                        poolAt(
                            48,
                            plan.rivers.get(id)?.side === 'north' ? 68 : 12,
                            3,
                            3,
                            0
                        )
                    break
                }
                const rx = n === 0 ? 3 + roll(2) : 3 + roll(lakeRadius)
                const ry =
                    n === 0 ? 3 + roll(2) : 3 + roll(Math.min(6, lakeRadius))
                const x = 11 + roll(width - 22),
                    y = 11 + roll(height - 22)
                if (
                    x - rx < 7 ||
                    x + rx >= width - 7 ||
                    y - ry < 7 ||
                    y + ry >= height - 7
                )
                    continue
                if (
                    x + rx >= 29 &&
                    x - rx <= 68 &&
                    y + ry >= 21 &&
                    y - ry <= 58
                )
                    continue
                if (
                    definition.biome === 'outskirts' &&
                    x - rx < 40 &&
                    y - ry < 56
                )
                    continue
                let free = true
                for (let j = y - ry - 2; free && j <= y + ry + 2; j++)
                    for (let i = x - rx - 2; i <= x + rx + 2; i++)
                        if (water[at(i, j)] || reserved[at(i, j)]) {
                            free = false
                            break
                        }
                if (!free) continue
                poolAt(x, y, rx, ry, roll(7) - 3)
                break
            }
        }
        function poolAt(x, y, rx, ry, bend) {
            for (let j = -ry; j <= ry; j++)
                for (let i = -rx; i <= rx; i++)
                    if (
                        ((i - bend * (j / ry) ** 2) / rx) ** 2 + (j / ry) ** 2 <
                        1
                    )
                        water[at(x + i, y + j)] = true
        }
    }
    for (let i = 0; i < water.length; i++) if (water[i]) solid[i] = 1
}
