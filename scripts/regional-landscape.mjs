import {
    CENTER_LOCATION_ID,
    GRID_SIZE,
    WORLD_DIRECTIONS,
    worldLocationId,
    WORLD_LOCATION_DEFINITIONS,
    worldLocationNeighbor,
} from '../contracts/src/world.ts'
import { seededRoll } from './generate-dungeon-encounters.mjs'

export const defaultRoadSeed = 'regional-roads-v1'
export const borderKey = (a, b) => [a, b].sort().join('/')

export const endKey = (id, side) => `${id}/end/${side}`

function roadEnds(seed) {
    const limit = 3 + seededRoll(`outer:${seed}`)(3)
    const sites = []
    for (const { id } of WORLD_LOCATION_DEFINITIONS) {
        const choices = Object.keys(WORLD_DIRECTIONS)
            .filter((side) => !worldLocationNeighbor(id, side))
            .map((side) => endKey(id, side))
            .map((key) => ({
                key,
                rank: seededRoll(`outer:${seed}:${key}`)(2 ** 32),
            }))
        // At most one dead end in a corner territory.
        if (choices.length)
            sites.push(choices.sort((a, b) => a.rank - b.rank)[0])
    }
    return new Set(
        sites
            .sort((a, b) => a.rank - b.rank)
            .slice(0, limit)
            .map((site) => site.key)
    )
}

// Follow a stretch of the outer wilderness. Intermediate maps need a
// crossing to reach both banks. A source or mouth can be walked around.
function riverCourses(seed, roads, basins, shorelines) {
    const roll = seededRoll(`rivers:${seed}`)
    const last = GRID_SIZE - 1
    const routes = []
    for (const [side, column, row] of [
        ['south', null, 0],
        ['north', null, last],
        ['east', 0, null],
        ['west', last, null],
    ]) {
        for (let start = 0; start <= last - 2; start++) {
            for (let stop = start + 2; stop <= last; stop++) {
                const ids = Array.from({ length: stop - start + 1 }, (_, i) =>
                    worldLocationId(column ?? start + i, row ?? start + i)
                )
                if (
                    seed === defaultRoadSeed &&
                    side === 'east' &&
                    ids.includes('map-0-1')
                )
                    continue
                const crossings = ids
                    .slice(1, -1)
                    .map((id) =>
                        borderKey(id, worldLocationNeighbor(id, side).id)
                    )
                routes.push({
                    side,
                    ids,
                    missing: crossings.filter((key) => !roads.has(key)),
                })
            }
        }
    }
    let best
    for (const [i, a] of routes.entries()) {
        for (const b of routes.slice(i + 1)) {
            if (a.ids.some((id) => b.ids.includes(id))) continue
            const occupied = [...a.ids, ...b.ids]
            const free = basins.filter((basin) =>
                basin.ids.every((id) => !occupied.includes(id))
            )
            if (!free.length) continue
            const basin = free.find(({ ids }) =>
                shorelines.some(
                    ({ a, b }) =>
                        ![a, b].some(
                            (id) => occupied.includes(id) || ids.includes(id)
                        )
                )
            )
            // Prefer existing crossings. A region with no such pair only
            // needs one extra road per missing intermediate crossing.
            const rank =
                (basin ? 0 : 10) +
                a.missing.length +
                b.missing.length +
                roll(65536) / 65536
            if (!best || rank < best.rank)
                best = { rank, pair: [a, b], basin: basin ?? free[0] }
        }
    }
    const rivers = new Map()
    for (const { ids, side, missing } of best.pair) {
        for (const key of missing) roads.add(key)
        // The channel is ordered by map coordinates. It can drain in
        // either direction, but one end must always be a source lake.
        const vertical = WORLD_DIRECTIONS[side].x !== 0
        const outlets = [
            [ids[0], vertical ? 'north' : 'west'],
            [ids.at(-1), vertical ? 'south' : 'east'],
        ].filter(
            ([id, direction]) =>
                !worldLocationNeighbor(id, direction) &&
                roads.has(borderKey(id, worldLocationNeighbor(id, side).id))
        )
        const outlet = outlets.length
            ? outlets[roll(outlets.length)][0]
            : undefined
        for (const [i, id] of ids.entries())
            rivers.set(id, {
                side,
                previous: ids[i - 1],
                next: ids[i + 1],
                outlet: id === outlet,
            })
    }
    return { rivers, basin: best.basin.ids }
}

// Kruskal's algorithm, with the four city gates first. Use the same ordered
// list for single-map exports as for a complete region, including extensions.
export function planRegion(seed = defaultRoadSeed) {
    const roll = seededRoll(`landscape:${seed}`)
    const edges = []
    const component = new Map()
    const degree = new Map()
    for (const { id } of WORLD_LOCATION_DEFINITIONS) {
        component.set(id, id)
        degree.set(id, 0)
        for (const side of ['east', 'south']) {
            const neighbor = worldLocationNeighbor(id, side)
            if (!neighbor) continue
            const key = borderKey(id, neighbor.id)
            const gate = [id, neighbor.id].includes(CENTER_LOCATION_ID)
            const rank = gate ? -1 : roll(2 ** 32)
            edges.push({ a: id, b: neighbor.id, key, rank })
        }
    }
    const roads = new Set()
    function connect({ a, b, key }) {
        roads.add(key)
        for (const id of [a, b]) degree.set(id, degree.get(id) + 1)
    }
    const extra = []
    for (const edge of edges.sort((a, b) => a.rank - b.rank)) {
        const first = component.get(edge.a)
        const second = component.get(edge.b)
        if (first === second) {
            extra.push(edge)
            continue
        }
        connect(edge)
        for (const [id, group] of component)
            if (group === second) component.set(id, first)
    }
    // Leave some quiet ends while allowing several alternative routes.
    let loops = 2 + roll(3)
    const leaves = new Set(
        [...degree].filter(([, n]) => n === 1).map(([id]) => id)
    )
    for (const edge of extra) {
        if (!loops) break
        const { a, b } = edge
        if (leaves.size - Number(leaves.has(a)) - Number(leaves.has(b)) < 3)
            continue
        leaves.delete(a)
        leaves.delete(b)
        connect(edge)
        loops--
    }

    // One large basin can occupy four adjoining wilderness corners.
    const basins = []
    const lakeRoll = seededRoll(`lake:${seed}`)
    for (const nw of WORLD_LOCATION_DEFINITIONS) {
        const ne = worldLocationNeighbor(nw.id, 'east')
        const sw = worldLocationNeighbor(nw.id, 'south')
        const se = sw && worldLocationNeighbor(sw.id, 'east')
        if (![nw, ne, sw, se].every((area) => area?.biome === 'wilds')) continue
        if (seed === defaultRoadSeed && sw.id === 'map-0-1') continue // Protect the northern pool in the fens.
        const keys = [
            [nw, ne],
            [nw, sw],
            [ne, se],
            [sw, se],
        ].map(([a, b]) => borderKey(a.id, b.id))
        const gaps = keys.filter((key) => !roads.has(key)).length
        basins.push({
            ids: [nw.id, ne.id, sw.id, se.id],
            rank: (gaps > 0 ? 100 : 0) + lakeRoll(100),
        })
    }
    const wilds = new Set(
        WORLD_LOCATION_DEFINITIONS.filter((area) => area.biome === 'wilds').map(
            (area) => area.id
        )
    )
    const shorelines = extra.filter(
        ({ a, b, key }) => wilds.has(a) && wilds.has(b) && !roads.has(key)
    )
    const { rivers, basin } = riverCourses(
        seed,
        roads,
        basins.sort((a, b) => b.rank - a.rank),
        shorelines
    )
    const occupied = new Set([...basin, ...rivers.keys()])
    const lakes = new Set()
    // Other lakes straddle roadless borders. Space them apart and keep
    // settlement approaches and authored waters free of new banks.
    const count = 3 + roll(3)
    for (const { a, b, key } of shorelines) {
        if (lakes.size >= count) break
        if (roads.has(key) || occupied.has(a) || occupied.has(b)) continue
        lakes.add(key)
        occupied.add(a)
        occupied.add(b)
    }
    return { roads, lakes, basin, rivers, ends: roadEnds(seed) }
}
