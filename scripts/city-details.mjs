import { recordProp } from './generate-depth.mjs'
import { soilGid } from './generate-ground.mjs'

export const stringProperty = (name, value) => ({ name, type: 'string', value })
export function cityAnchor(id, key, x, y) {
    return {
        id,
        name: key,
        type: 'city_anchor',
        point: true,
        x: x * 16 + 8,
        y: y * 16 + 8,
        width: 0,
        height: 0,
        rotation: 0,
        visible: false,
        properties: [stringProperty('anchorId', key)],
    }
}
export function drawChapelTower(ctx, plot) {
    const { structures, solid, at } = ctx
    for (let y = 0; y < 4; y++)
        for (let x = 0; x < 3; x++) {
            structures[at(plot.x + 3 + x, plot.y + y)] =
                512 + (y === 0 ? 96 : y === 3 ? 120 : 108) + x
            solid[at(plot.x + 3 + x, plot.y + y)] = 1
        }
}
export function drawCemetery(ctx, plot, nextId) {
    const { at, terrain, plants, objects, solid, roads } = ctx
    const x = plot.x + 10,
        y = plot.y + 4,
        w = 10,
        h = 11
    for (let dy = 0; dy < h; dy++)
        for (let dx = 0; dx < w; dx++) {
            terrain[at(x + dx, y + dy)] = soilGid
            plants[at(x + dx, y + dy)] = 0
        }
    const fence = (dx, dy, tile) => {
        objects[at(x + dx, y + dy)] = tile
        solid[at(x + dx, y + dy)] = 1
    }
    for (let dx = 0; dx < w; dx++) {
        fence(dx, 0, dx === 0 ? 2 : dx === w - 1 ? 4 : 15)
        if (dx !== 2 && dx !== 3)
            fence(dx, h - 1, dx === 0 ? 10 : dx === w - 1 ? 12 : 15)
    }
    for (let dy = 1; dy < h - 1; dy++) {
        fence(0, dy, 5)
        fence(w - 1, dy, 5)
    }
    const anchors = []
    let grave = 1
    for (const dy of [1, 5])
        for (const dx of [1, 4, 7]) {
            objects[at(x + dx, y + dy)] = 204
            solid[at(x + dx, y + dy)] = 1
            recordProp(ctx, x + dx, y + dy, 1, 1, [204], 'grave_decoration')
            ctx.propPlacements.at(-1).semanticId =
                `novogorod:cemetery:headstone-${grave}`
            anchors.push(
                cityAnchor(
                    nextId(),
                    `spawn.grave-${grave++}`,
                    x + dx,
                    y + dy + 1
                )
            )
        }
    for (let dy = 1; dy < h; dy++)
        for (let dx = 1; dx < w - 1; dx++) {
            if (![2, 3].includes(dx) && ![3, 4, 7, 8].includes(dy)) continue
            if (solid[at(x + dx, y + dy)]) continue
            terrain[at(x + dx, y + dy)] = 1024
            roads[at(x + dx, y + dy)] = true
        }
    anchors.push({
        id: nextId(),
        name: 'Кладбище часовни',
        type: 'city_area',
        x: x * 16,
        y: y * 16,
        width: w * 16,
        height: h * 16,
        rotation: 0,
        visible: false,
        properties: [stringProperty('anchorId', 'cemetery')],
    })
    return { anchors, entrance: [x + 2, y + h], bounds: { x, y, w, h } }
}
export function addCityResources(ctx) {
    const { at, objects, solid } = ctx
    function prop(key, x, y, columns, rows, tiles, kind, treeProfile) {
        const footprintRows = kind === 'tree' ? (columns === 1 ? 1 : 2) : rows
        for (let index = 0; index < tiles.length; index++) {
            const px = x + (index % columns),
                py = y + Math.floor(index / columns)
            objects[at(px, py)] = tiles[index]
            if (py >= y + rows - footprintRows) solid[at(px, py)] = 1
        }
        recordProp(ctx, x, y, columns, rows, tiles, kind, treeProfile)
        ctx.propPlacements.at(-1).semanticId = `novogorod:resource:${key}`
    }
    let index = 1
    for (const [x, y] of [
        [5, 7],
        [6, 21],
        [5, 51],
        [6, 61],
        [89, 7],
        [89, 21],
        [89, 51],
        [89, 61],
    ])
        prop(`tree-${index++}`, x, y, 1, 2, [516, 528], 'tree', 'pine')
    for (const [x, y] of [
        [4, 14],
        [89, 14],
        [4, 54],
        [89, 54],
    ])
        prop(
            `tree-${index++}`,
            x,
            y,
            3,
            4,
            Array.from(
                { length: 12 },
                (_, cell) => 198 + (5 + Math.floor(cell / 3)) * 16 + (cell % 3)
            ),
            'tree',
            'forest'
        )
    index = 1
    for (const [x, y] of [
        [5, 31],
        [5, 47],
        [89, 31],
        [89, 47],
        [20, 73],
        [32, 73],
        [61, 73],
        [75, 73],
    ])
        prop(`bush-${index++}`, x, y, 2, 2, [316, 317, 332, 333], 'plant')
    index = 1
    for (const [x, y] of [
        [20, 6],
        [75, 6],
        [21, 71],
        [75, 71],
    ])
        prop(`stone-${index++}`, x, y, 1, 1, [214], 'stone')
}

export function addCityFurniture(ctx, plaza, serviceFronts) {
    const { at, width, height, objects, reserved, roads, solid, structures } =
        ctx
    const inside = (x, y) => x > 12 && y > 12 && x < 84 && y < 67
    const walkableRoad = (x, y) => {
        const index = at(x, y)
        return inside(x, y) && roads[index] && !solid[index] && !objects[index]
    }
    function fits(x, y, columns) {
        for (let dx = 0; dx < columns; dx++) {
            const index = at(x + dx, y)
            if (
                !inside(x + dx, y) ||
                reserved[index] ||
                roads[index] ||
                solid[index] ||
                objects[index] ||
                structures[index]
            )
                return false
        }
        return (
            walkableRoad(x - 1, y) ||
            walkableRoad(x + columns, y) ||
            Array.from({ length: columns }, (_, dx) => x + dx).some(
                (column) =>
                    walkableRoad(column, y - 1) || walkableRoad(column, y + 1)
            )
        )
    }
    function place(key, x, y, tiles, kind) {
        for (const [dx, gid] of tiles.entries()) {
            const index = at(x + dx, y)
            objects[index] = gid
            solid[index] = 1
            reserved[index] = true
        }
        recordProp(ctx, x, y, tiles.length, 1, tiles, kind, undefined, true)
        ctx.propPlacements.at(-1).semanticId = `novogorod:${key}`
    }
    const center = plaza.x + (plaza.w - 1) / 2
    const columns = Array.from(
        { length: plaza.w + 3 },
        (_, i) => plaza.x - 2 + i
    ).sort(
        (a, b) =>
            Math.abs(a + 0.5 - center) - Math.abs(b + 0.5 - center) || a - b
    )
    for (const [side, start, step] of [
        ['north', plaza.y - 1, -1],
        ['south', plaza.y + plaza.h, 1],
    ]) {
        let placed = false
        for (let y = start; inside(plaza.x, y); y += step) {
            const x = columns.find((column) => fits(column, y, 2))
            if (x === undefined) continue
            place(`bench:${side}`, x, y, [217, 218], 'bench')
            placed = true
            break
        }
        if (!placed)
            throw new Error(`No roadside bench location ${side} of the plaza`)
    }
    for (const [service, kind, gid] of [
        ['inn', 'tub', 199],
        ['baker', 'jar', 202],
        ['workshop', 'crate', 203],
    ]) {
        const [fx, fy] = serviceFronts.get(service)
        const candidates = []
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (fits(x, y, 1)) candidates.push([x, y])
            }
        }
        const distance = ([x, y]) => Math.abs(x - fx) + Math.abs(y - fy)
        const point = candidates.sort((a, b) => distance(a) - distance(b))[0]
        if (!point)
            throw new Error(`No roadside storage location by ${service}`)
        place(`storage:${service}:${kind}`, ...point, [gid], kind)
    }
}
