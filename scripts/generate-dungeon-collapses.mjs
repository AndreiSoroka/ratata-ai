import {
    readDungeonFloorPointPlan,
    seededRoll,
} from './generate-dungeon-encounters.mjs'
import { walkDistances } from './generate-dungeons.mjs'

// Original 0x72 Dungeon atlas, zero-based rows and columns.
export const dungeonCrackedFloorGid = 2048 + 4 * 32 + 2
export const dungeonHoleGid = 2048 + 9 * 32 + 6
export const alternateStairGid = 2437
export const alternateAscentGid = 3232
const alternateAscentTileset = {
    firstgid: alternateAscentGid,
    source: 'tilesets/Novogorod/dungeon-compact-ascent.json',
}

const layer = (map, name) => map.layers.find((entry) => entry.name === name)
const objects = (map, name) => layer(map, name)?.objects ?? []
const property = (object, name) =>
    object.properties.find((entry) => entry.name === name)?.value

function layout({ id, map }) {
    const rooms = objects(map, 'Dungeon rooms')
    const passages = objects(map, 'Dungeon passages')
    const [up, down] = ['up', 'down'].map((direction) =>
        passages.find(
            (entry) =>
                property(entry, 'direction') === direction &&
                property(entry, 'alternate') !== true
        )
    )
    const { width, height, tilewidth, tileheight } = map
    const at = (x, y) => y * width + x
    const cell = ({ x, y }) =>
        at(Math.floor(x / tilewidth), Math.floor(y / tileheight))
    const solid = layer(map, 'Collision').data
    const stone = layer(map, 'Stone floor').data
    const surfaces = layer(map, 'Footstep surfaces').data
    const furnishing = layer(map, 'Exit arch and wall torches').data
    const closedDoors = new Set()
    const reserved = new Set(
        [
            ...objects(map, 'Dungeon lights'),
            ...objects(map, 'Dungeon spawns'),
        ].map(cell)
    )
    for (const secret of objects(map, 'Dungeon secrets')) {
        reserved.add(cell(secret) + width)
        for (const patch of JSON.parse(property(secret, 'tiles')))
            reserved.add(patch.index)
    }
    for (const door of objects(map, 'World interactions')) {
        if (property(door, 'waterSource') === 'spring') {
            reserveBounds(reserved, at, tilewidth, tileheight, {
                ...door,
                y: door.y + tileheight,
            })
        }
        if (door.type !== 'door') continue
        if (property(door, 'doorState') !== 'open')
            reserveBounds(closedDoors, at, tilewidth, tileheight, door)
        // A collapse must leave both sides of the threshold available for opening it.
        reserveBounds(reserved, at, tilewidth, tileheight, {
            ...door,
            y: door.y - tileheight,
            height: door.height + 2 * tileheight,
        })
    }
    for (const prop of objects(map, 'Depth props')) {
        if (prop.name === 'dungeon-column')
            reserveBounds(reserved, at, tilewidth, tileheight, prop)
    }
    return {
        id,
        map,
        rooms,
        passages,
        up,
        down,
        width,
        height,
        tilewidth,
        tileheight,
        at,
        cell,
        solid,
        stone,
        surfaces,
        furnishing,
        reserved,
        closedDoors,
        walkable: solid.filter((value) => value === 0).length,
        fragileCells: new Set(),
    }
}

function reserveBounds(reserved, at, tilewidth, tileheight, bounds) {
    const right = Math.ceil((bounds.x + bounds.width) / tilewidth)
    const bottom = Math.ceil((bounds.y + bounds.height) / tileheight)
    for (let y = Math.floor(bounds.y / tileheight); y < bottom; y++)
        for (let x = Math.floor(bounds.x / tilewidth); x < right; x++)
            reserved.add(at(x, y))
}

function contains({ x, y, width, height }, point) {
    return (
        point.x >= x &&
        point.x < x + width &&
        point.y >= y &&
        point.y < y + height
    )
}

function isOrdinaryFloor(floor, point) {
    const room = floor.rooms.find((room) => contains(room, point))
    return (
        room !== undefined &&
        clearCollapseTile(floor, point) &&
        hasRoomSquare(floor, room, point)
    )
}

function clearCollapseTile(floor, point) {
    const index = floor.cell(point)
    return (
        point.x >= 0 &&
        point.y >= 0 &&
        point.x < floor.width * floor.tilewidth &&
        point.y < floor.height * floor.tileheight &&
        floor.solid[index] === 0 &&
        floor.stone[index] > 0 &&
        floor.surfaces[index] > 0 &&
        floor.furnishing[index] === 0 &&
        !floor.reserved.has(index) &&
        floor.passages.every(
            (passage) =>
                Math.hypot(
                    point.x - property(passage, 'arrivalX'),
                    point.y - property(passage, 'arrivalY')
                ) >=
                2 * floor.tilewidth
        )
    )
}

function hasCorridorBypass(floor, { x, y }) {
    const { tilewidth, tileheight } = floor
    const inCorridor = (point) =>
        clearCollapseTile(floor, point) &&
        !floor.rooms.some((room) => contains(room, point))
    for (const [dx, dy] of [
        [tilewidth, 0],
        [0, tileheight],
    ]) {
        const offset = (along, side = 0) => ({
            x: x + along * dx + side * (dy ? tilewidth : 0),
            y: y + along * dy + side * (dx ? tileheight : 0),
        })
        if (
            [-2, -1, 0, 1, 2].every((along) => inCorridor(offset(along))) &&
            [-1, 1].some((side) =>
                [-1, 0, 1].every((along) => inCorridor(offset(along, side)))
            )
        )
            return true
    }
    return false
}

function hasRoomSquare(floor, room, { x, y }) {
    const sides = [-1, 1]
    return sides.some((horizontal) =>
        sides.some((vertical) => {
            const besideX = x + horizontal * floor.tilewidth
            const besideY = y + vertical * floor.tileheight
            const neighbors = [
                { x: besideX, y },
                { x, y: besideY },
                { x: besideX, y: besideY },
            ]
            return neighbors.every((point) => {
                const index = floor.cell(point)
                return (
                    contains(room, point) &&
                    floor.solid[index] === 0 &&
                    floor.stone[index] > 0
                )
            })
        })
    )
}

function reciprocal(upper, lower) {
    return (
        upper.down &&
        lower.up &&
        property(upper.down, 'destinationLocationId') === lower.id &&
        property(upper.down, 'destinationPassageId') ===
            property(lower.up, 'id') &&
        property(lower.up, 'destinationLocationId') === upper.id &&
        property(lower.up, 'destinationPassageId') ===
            property(upper.down, 'id')
    )
}

function destinationOf(position, upper, lower) {
    // A wide stair's midpoint lies between two cells, on a different axis
    // when it is turned. Compare actual tile centers on the two floors.
    const anchor = (coordinate, size) =>
        (Math.floor(coordinate / size) + 0.5) * size
    return {
        x:
            position.x +
            anchor(lower.up.x, lower.tilewidth) -
            anchor(upper.down.x, upper.tilewidth),
        y:
            position.y +
            anchor(lower.up.y, lower.tileheight) -
            anchor(upper.down.y, upper.tileheight),
    }
}

function keepsRoutes(floor, index) {
    const arrival = floor.cell({
        x: property(floor.up, 'arrivalX'),
        y: property(floor.up, 'arrivalY'),
    })
    const hole = new Set([index])
    const distances = walkDistances(floor, [arrival], hole)
    if (
        distances.reduce(
            (openCells, distance) => openCells + Number(distance >= 0),
            0
        ) !==
        floor.walkable - 1
    ) {
        return false
    }
    if (!floor.closedDoors.size) return true

    // Test the component that contains the hole before and after the collapse.
    // The entrance may be outside this component when a door is closed.
    const { closedDoors, solid, width } = floor
    const neighbor = [index - 1, index + 1, index - width, index + width].find(
        (cell) => !solid[cell] && !closedDoors.has(cell)
    )
    if (neighbor === undefined) return false
    const before = walkDistances(floor, [index], closedDoors)
    const after = walkDistances(
        floor,
        [neighbor],
        new Set([...closedDoors, index])
    )
    return before.every(
        (distance, cell) => distance < 0 || cell === index || after[cell] >= 0
    )
}

function candidates(upper, lower) {
    const result = []
    const rooms = upper.rooms.slice().sort((a, b) => a.y - b.y || a.x - b.x)
    for (const room of rooms) {
        for (
            let y = room.y + upper.tileheight / 2;
            y < room.y + room.height;
            y += upper.tileheight
        ) {
            for (
                let x = room.x + upper.tilewidth / 2;
                x < room.x + room.width;
                x += upper.tilewidth
            ) {
                const position = { x, y }
                const destination = destinationOf(position, upper, lower)
                if (
                    isOrdinaryFloor(upper, position) &&
                    isOrdinaryFloor(lower, destination)
                )
                    result.push({ position, destination })
            }
        }
    }
    return result
}

function corridorCandidates(upper, lower) {
    const result = []
    const { width, tilewidth, tileheight } = upper
    for (const [index, gid] of upper.stone.entries()) {
        if (gid === 0 || upper.solid[index] !== 0) continue
        const position = {
            x: ((index % width) + 0.5) * tilewidth,
            y: (Math.floor(index / width) + 0.5) * tileheight,
        }
        if (upper.rooms.some((room) => contains(room, position))) continue
        const destination = destinationOf(position, upper, lower)
        if (
            isOrdinaryFloor(lower, destination) &&
            hasCorridorBypass(upper, position)
        )
            result.push({ position, destination })
    }
    return result
}

function findPlacement(choices, roll, upper, lower, routable, corridor) {
    if (choices.length === 0) return undefined
    const start = roll(choices.length)
    return choices
        .slice(start)
        .concat(choices.slice(0, start))
        .find(({ position, destination }) =>
            validPlacement(
                upper,
                lower,
                position,
                destination,
                routable,
                corridor
            )
        )
}

function collapsePicker(upper, lower, seed, count, fixture) {
    const stream = `${seed}:${upper.id}:${lower.id}:collapse`
    const roll = seededRoll(stream)
    const corridorRoll = seededRoll(`${stream}:corridor`)
    const rooms = fixture ? [fixture] : candidates(upper, lower)
    const corridors = fixture ? [] : corridorCandidates(upper, lower)
    const pickCorridor = (routable) => {
        const site = findPlacement(
            corridors,
            corridorRoll,
            upper,
            lower,
            routable,
            true
        )
        if (site === undefined) return undefined
        corridors.length = 0
        return { ...site, minimumWeightKg: 55 + corridorRoll(21) }
    }
    return (placed, routable) => {
        const prioritizeCorridor = placed === 0 && count > 1
        if (prioritizeCorridor) {
            const corridor = pickCorridor(routable)
            if (corridor !== undefined) return corridor
        }
        const minimumWeightKg = fixture?.minimumWeightKg ?? 55 + roll(21)
        const room = findPlacement(rooms, roll, upper, lower, routable, false)
        if (room !== undefined) {
            rooms.splice(rooms.indexOf(room), 1)
            return { ...room, minimumWeightKg }
        }
        return prioritizeCorridor ? undefined : pickCorridor(routable)
    }
}

/** Match complete floor layouts by their reciprocal stairs before publishing maps. */
export function generateDungeonCollapses(floors, seed, debugFixtures) {
    const layouts = floors.map(layout)
    const byId = new Map(layouts.map((floor) => [floor.id, floor]))
    const result = []
    for (const upper of layouts) {
        const fixture = debugFixtures?.[upper.id]
        const count = debugFixtures
            ? Number(fixture !== undefined)
            : (readDungeonFloorPointPlan(upper.map, seed)?.targetCollapses ?? 0)
        if (count === 0) continue
        if (!upper.down) continue
        const lower = byId.get(property(upper.down, 'destinationLocationId'))
        if (!lower || !reciprocal(upper, lower)) {
            throw new Error(`Invalid collapsing floor pair for ${upper.id}`)
        }
        const pick = collapsePicker(upper, lower, seed, count, fixture)
        let routable = upper
        for (let placed = 0; placed < count; placed++) {
            const choice = pick(placed, routable)
            if (!choice) {
                if (fixture)
                    throw new Error(`Invalid debug trap fixture on ${upper.id}`)
                break
            }
            const { position, destination, minimumWeightKg } = choice
            const cell = upper.cell(position)
            upper.reserved.add(cell)
            lower.reserved.add(lower.cell(destination))
            routable = collapsed(routable, cell)
            result.push({
                id: fixture
                    ? `${upper.id}:collapse`
                    : `${upper.id}:collapse:${cell}`,
                locationId: upper.id,
                cell,
                position,
                destinationLocationId: lower.id,
                destination,
                minimumWeightKg,
                holeGid: dungeonHoleGid,
                surfaceGid: upper.surfaces[cell],
            })
        }
    }
    if (debugFixtures && result.length !== Object.keys(debugFixtures).length) {
        throw new Error('Unmatched debug collapsing floor fixture')
    }
    return result
}

/** Add independent compact stair pairs to the complete layouts of adjacent floors. */
export function addAlternateDungeonStairs(floors, seed, collapses) {
    const layouts = stairLayouts(floors, collapses)
    for (const upper of layouts.values()) {
        if (!upper.down || hasAlternate(upper, 'down')) continue
        const lower = alternateLowerFloor(layouts, upper)
        const down = chooseDescentSite(
            upper,
            `${seed}:${upper.id}:alternate-stair`
        )
        if (!down) continue
        const up = chooseAscentSite(
            lower,
            `${seed}:${lower.id}:alternate-ascent`
        )
        if (!up) continue
        stampAlternatePair(upper, lower, down, up)
    }
}

/** Add at most one shortcut around an intermediate floor in each generated cave. */
export function addDungeonShortcutStairs(floors, seed, collapses) {
    const layouts = stairLayouts(floors, collapses)
    const byCave = new Map()
    const placed = new Set()
    for (const upper of layouts.values()) {
        const cave = property(upper.map, 'dungeonId')
        if (upper.passages.some((passage) => property(passage, 'skipsFloor')))
            placed.add(cave)
        const middle = floorBelow(layouts, upper)
        if (!middle) continue
        const lower = floorBelow(layouts, middle)
        if (!lower) continue
        const candidates = byCave.get(cave) ?? []
        candidates.push({ upper, lower })
        byCave.set(cave, candidates)
    }
    for (const [cave, pairs] of byCave) {
        if (placed.has(cave)) continue
        const roll = seededRoll(`${seed}:${cave}:shortcut`)
        const ranked = pairs
            .map(({ upper, lower }) => ({
                upper,
                lower,
                // Where possible, put the shortcut beside both one-level routes.
                rank: Number(hasAlternate(upper, 'down')) * 1000 + roll(1000),
            }))
            .sort((a, b) => b.rank - a.rank)
        for (const { upper, lower } of ranked) {
            const down = chooseDescentSite(
                upper,
                `${seed}:${upper.id}:shortcut-down`
            )
            if (!down) continue
            const up = chooseAscentSite(
                lower,
                `${seed}:${lower.id}:shortcut-up`
            )
            if (!up) continue
            stampAlternatePair(upper, lower, down, up, 'shortcut')
            break
        }
    }
}

export function addDebugAlternateDungeonStairs(floors, collapses) {
    const layouts = stairLayouts(floors, collapses)
    const upper = layouts.get('dungeon-debug-deep')
    if (!upper || hasAlternate(upper, 'down')) return
    const lower = alternateLowerFloor(layouts, upper)
    const down = { x: 280, y: 296 }
    const up = { x: 88, y: 104 }
    if (
        !stairClearance(upper, down.x, down.y) ||
        !keepsStairRoutes(upper, down) ||
        !ascentClearance(lower, up)
    ) {
        throw new Error(`Invalid fixed alternate stair pair for ${upper.id}`)
    }
    stampAlternatePair(upper, lower, down, up)
}

function stairLayouts(floors, collapses) {
    const layouts = new Map(floors.map((floor) => [floor.id, layout(floor)]))
    for (const collapse of collapses) {
        const upper = layouts.get(collapse.locationId)
        const lower = layouts.get(collapse.destinationLocationId)
        upper?.reserved.add(collapse.cell)
        upper?.fragileCells.add(collapse.cell)
        if (lower) lower.reserved.add(lower.cell(collapse.destination))
    }
    return layouts
}

function hasAlternate(floor, direction) {
    return floor.passages.some(
        (passage) =>
            property(passage, 'alternate') === true &&
            property(passage, 'skipsFloor') !== true &&
            property(passage, 'direction') === direction
    )
}

function floorBelow(layouts, upper) {
    if (!upper.down) return undefined
    const lower = layouts.get(property(upper.down, 'destinationLocationId'))
    return lower && reciprocal(upper, lower) ? lower : undefined
}

function alternateLowerFloor(layouts, upper) {
    const lower = floorBelow(layouts, upper)
    if (!lower || hasAlternate(lower, 'up')) {
        throw new Error(`Invalid alternate stair pair for ${upper.id}`)
    }
    return lower
}

function chooseDescentSite(floor, seed) {
    const candidates = stairSites(floor)
    if (candidates.length === 0) return undefined
    const start = seededRoll(seed)(candidates.length)
    const after = withoutFragileFloorAndStairs(floor)
    return candidates
        .slice(start)
        .concat(candidates.slice(0, start))
        .find((point) => keepsStairRoutes(floor, point, after))
}

function chooseAscentSite(floor, seed) {
    const { tilewidth, tileheight } = floor
    const candidates = []
    for (const room of floor.rooms) {
        const y = room.y - tileheight / 2
        for (
            let x = room.x + 1.5 * tilewidth;
            x < room.x + room.width - tilewidth;
            x += tilewidth
        ) {
            const point = { x, y }
            if (
                stairSiteSpacing(floor, x, y) &&
                ascentClearance(floor, point)
            ) {
                candidates.push(point)
            }
        }
    }
    return candidates.length === 0
        ? undefined
        : candidates[seededRoll(seed)(candidates.length)]
}

function ascentClearance(floor, point) {
    const { width, solid, furnishing, reserved, cell } = floor
    const index = cell(point)
    // Keep the opening enclosed by solid masonry on three sides.
    for (const wall of [index - 1, index, index + 1, index - width]) {
        if (solid[wall] !== 1 || furnishing[wall] || reserved.has(wall)) {
            return false
        }
    }
    // Leave room to approach and step away from the recess on the hall side.
    for (const row of [index + width, index + width * 2]) {
        for (const approach of [row - 1, row, row + 1]) {
            if (!clearStairFloor(floor, approach)) return false
        }
    }
    return true
}

function withoutFragileFloorAndStairs(floor) {
    const blocked = [
        ...floor.fragileCells,
        ...floor.passages
            .filter((passage) => property(passage, 'alternate') === true)
            .map(floor.cell),
    ]
    return blocked.reduce(collapsed, floor)
}

function keepsStairRoutes(
    floor,
    position,
    after = withoutFragileFloorAndStairs(floor)
) {
    const index = floor.cell(position)
    return (
        keepsRoutes(floor, index) &&
        (after === floor || keepsRoutes(after, index))
    )
}

function stairSites(floor) {
    const { tilewidth, tileheight } = floor
    const sites = []
    for (const room of floor.rooms) {
        for (
            let y = room.y + 1.5 * tileheight;
            y < room.y + room.height - tileheight;
            y += tileheight
        ) {
            for (
                let x = room.x + 1.5 * tilewidth;
                x < room.x + room.width - tilewidth;
                x += tilewidth
            ) {
                if (
                    stairClearance(floor, x, y) &&
                    stairSiteSpacing(floor, x, y)
                ) {
                    sites.push({ x, y })
                }
            }
        }
    }
    return sites
}

function stairSiteSpacing({ tilewidth, passages }, x, y) {
    return passages.every(
        (passage) =>
            Math.hypot(x - passage.x, y - passage.y) >= 3 * tilewidth &&
            Math.hypot(
                x - property(passage, 'arrivalX'),
                y - property(passage, 'arrivalY')
            ) >=
                3 * tilewidth
    )
}

function stairClearance(floor, x, y) {
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            const index = floor.cell({
                x: x + dx * floor.tilewidth,
                y: y + dy * floor.tileheight,
            })
            if (!clearStairFloor(floor, index)) return false
        }
    }
    return true
}

function clearStairFloor(floor, index) {
    return (
        floor.solid[index] === 0 &&
        floor.stone[index] > 0 &&
        floor.surfaces[index] > 0 &&
        floor.furnishing[index] === 0 &&
        !floor.reserved.has(index)
    )
}

function collapsed(floor, cell) {
    const solid = floor.solid.slice()
    solid[cell] = 1
    return { ...floor, solid, walkable: floor.walkable - 1 }
}

function stampAlternatePair(upper, lower, down, up, kind = 'alternate') {
    stampAlternateStair(upper, down, lower, 'down', kind)
    stampAlternateStair(lower, up, upper, 'up', kind)
}

function stampAlternateStair(floor, { x, y }, target, direction, kind) {
    const { id, map, passages, tilewidth, tileheight } = floor
    const prop = (name, type, value) => ({ name, type, value })
    const descending = direction === 'down'
    const opposite = descending ? 'up' : 'down'
    passages.push({
        ...floor[direction],
        id: map.nextobjectid++,
        x,
        y,
        properties: [
            prop('id', 'string', `${id}:${kind}-${direction}`),
            prop('destinationLocationId', 'string', target.id),
            prop(
                'destinationPassageId',
                'string',
                `${target.id}:${kind}-${opposite}`
            ),
            prop('direction', 'string', direction),
            prop('alternate', 'bool', true),
            ...(kind === 'shortcut' ? [prop('skipsFloor', 'bool', true)] : []),
            prop('arrivalX', 'int', x),
            prop('arrivalY', 'int', y + tileheight),
            prop('triggerX', 'int', x - tilewidth / 2),
            prop('triggerY', 'int', y - tileheight / 2),
            prop('triggerWidth', 'int', tilewidth),
            prop('triggerHeight', 'int', tileheight),
        ],
    })
    const index = floor.cell({ x, y })
    if (descending) {
        floor.stone[index] = alternateStairGid
        return
    }
    floor.solid[index] = 0
    floor.surfaces[index] = floor.surfaces[index + floor.width]
    floor.furnishing[index] = alternateAscentGid
    floor.walkable++
    if (!map.tilesets.some(({ firstgid }) => firstgid === alternateAscentGid)) {
        map.tilesets.push(alternateAscentTileset)
        map.tilesets.sort((a, b) => a.firstgid - b.firstgid)
    }
}

function validPlacement(
    upper,
    lower,
    position,
    destination,
    routable,
    corridor
) {
    const aligned = destinationOf(position, upper, lower)
    return (
        aligned.x === destination.x &&
        aligned.y === destination.y &&
        (corridor
            ? hasCorridorBypass(routable, position)
            : isOrdinaryFloor(upper, position)) &&
        isOrdinaryFloor(lower, destination) &&
        keepsRoutes(routable, upper.cell(position))
    )
}
