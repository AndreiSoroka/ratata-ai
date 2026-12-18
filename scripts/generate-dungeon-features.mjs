import {
    debugDungeonCollapses,
    debugDungeonSpike,
} from './generate-debug-dungeons.mjs'
import {
    addAlternateDungeonStairs,
    addDebugAlternateDungeonStairs,
    addDungeonShortcutStairs,
    dungeonCrackedFloorGid,
    generateDungeonCollapses,
} from './generate-dungeon-collapses.mjs'
import {
    dungeonFloorPointReport,
    readDungeonFloorPointPlan,
    seededRoll,
    tiledProperty as property,
} from './generate-dungeon-encounters.mjs'
import { completeDungeonFloorMobs } from './generate-dungeon-mobs.mjs'

/** Finalize stairs and encounter hazards in the same order for play and preview. */
export function generateDungeonFloorFeatures(floors, seed, fixed = false) {
    const collapses = generateDungeonCollapses(
        floors,
        seed,
        fixed ? debugDungeonCollapses : undefined
    )
    if (fixed) {
        addDebugAlternateDungeonStairs(floors, collapses)
    } else {
        addAlternateDungeonStairs(floors, seed, collapses)
        addDungeonShortcutStairs(floors, seed, collapses)
    }

    const spikes = new Map()
    const pointReports = new Map()
    for (const { id, map } of floors) {
        const floorCollapses = collapses.filter(
            ({ locationId }) => locationId === id
        )
        const stone = map.layers.find(({ name }) => name === 'Stone floor').data
        for (const { cell } of floorCollapses)
            stone[cell] = dungeonCrackedFloorGid

        if (fixed) {
            if (id !== debugDungeonSpike.locationId) continue
            const index =
                debugDungeonSpike.tileY * map.width + debugDungeonSpike.tileX
            const plate = spikeCandidates(id, map, collapses, false).rooms.find(
                (choice) => choice.index === index
            )
            if (plate === undefined)
                throw new Error('Invalid debug dungeon spikes placement')
            spikes.set(id, [{ ...plate, id: `${id}:spikes` }])
            continue
        }
        const plan = readDungeonFloorPointPlan(map, seed)
        // A missing collapse leaves one more target for spikes.
        const plates = selectSpikePlates(
            map,
            spikeCandidates(id, map, collapses, true),
            plan.targetTraps - floorCollapses.length,
            seededRoll(`${seed}:${id}:spikes`)
        )
        spikes.set(id, plates)
        const hazardCells = new Set(plates.map(({ index }) => index))
        for (const collapse of collapses) {
            if (collapse.locationId === id) hazardCells.add(collapse.cell)
            if (collapse.destinationLocationId === id) {
                const { x, y } = collapse.destination
                hazardCells.add(
                    Math.floor(y / map.tileheight) * map.width +
                        Math.floor(x / map.tilewidth)
                )
            }
        }
        const placedMobs = completeDungeonFloorMobs(
            map,
            seed,
            plan,
            hazardCells
        )
        pointReports.set(
            id,
            dungeonFloorPointReport(
                plan,
                placedMobs,
                floorCollapses.length + plates.length
            )
        )
    }
    return { collapses, spikes, pointReports }
}

function selectSpikePlates(
    { tilewidth, tileheight },
    { rooms, corridors },
    count,
    roll
) {
    const plates = []
    // Keep most plates in rooms and use part of the same budget in corridors.
    const corridorTarget = count > 1 ? Math.max(1, Math.floor(count / 4)) : 0
    while (plates.length < count) {
        const [preferred, alternate] =
            plates.length < count - corridorTarget
                ? [rooms, corridors]
                : [corridors, rooms]
        const choices = preferred.length > 0 ? preferred : alternate
        if (choices.length === 0) break
        const plate = choices[roll(choices.length)]
        plates.push(plate)
        // Keep the walkable ring around each plate free of other plates.
        const outsideClearance = ({ position }) =>
            Math.abs(position.x - plate.position.x) >= 3 * tilewidth ||
            Math.abs(position.y - plate.position.y) >= 3 * tileheight
        rooms = rooms.filter(outsideClearance)
        corridors = corridors.filter(outsideClearance)
    }
    return plates
}

function spikeCandidates(id, map, collapses, procedural) {
    const { width, tilewidth, tileheight } = map
    const layers = new Map(map.layers.map((layer) => [layer.name, layer]))
    const objects = (name) => layers.get(name)?.objects ?? []
    const tiles = (name) => layers.get(name)?.data ?? []
    const rooms = objects('Dungeon rooms')
    const stone = tiles('Stone floor')
    const footsteps = tiles('Footstep surfaces')
    const solid = tiles('Collision')
    const walls = tiles('Dungeon walls')
    const furnishings = tiles('Exit arch and wall torches')
    const reserved = reservedSpikeCells(id, map, objects, collapses)
    const ordinaryFloor = (index) =>
        solid[index] === 0 &&
        walls[index] === 0 &&
        furnishings[index] === 0 &&
        !reserved.has(index)
    const ring = [
        -width - 1,
        -width,
        -width + 1,
        -1,
        1,
        width - 1,
        width,
        width + 1,
    ]
    const candidates = { rooms: [], corridors: [] }
    for (const [index, floorGid] of stone.entries()) {
        const surfaceGid = footsteps[index]
        const column = index % width
        if (
            floorGid <= 0 ||
            !(surfaceGid > 0) ||
            !ordinaryFloor(index) ||
            (procedural &&
                (column === 0 ||
                    column === width - 1 ||
                    !ring.every((offset) => ordinaryFloor(index + offset))))
        ) {
            continue
        }
        const x = column * tilewidth
        const y = Math.floor(index / width) * tileheight
        const position = { x: x + tilewidth / 2, y: y + tileheight / 2 }
        const inRoom = rooms.some(
            (room) =>
                position.x >= room.x &&
                position.x < room.x + room.width &&
                position.y >= room.y &&
                position.y < room.y + room.height
        )
        if (!procedural && !inRoom) continue
        const pool = inRoom ? candidates.rooms : candidates.corridors
        pool.push({
            id: `${id}:spikes:${index}`,
            locationId: id,
            index,
            position,
            bounds: { x, y, width: tilewidth, height: tileheight },
            surfaceGid,
        })
    }
    return candidates
}

function reservedSpikeCells(id, map, objects, collapses) {
    const { width, height, tilewidth, tileheight } = map
    const reserved = new Set()
    const reserve = ({ x, y, width: spanX, height: spanY }) => {
        const right = Math.min(width, Math.ceil((x + spanX) / tilewidth))
        const bottom = Math.min(height, Math.ceil((y + spanY) / tileheight))
        for (
            let row = Math.max(0, Math.floor(y / tileheight));
            row < bottom;
            row++
        ) {
            for (
                let col = Math.max(0, Math.floor(x / tilewidth));
                col < right;
                col++
            ) {
                reserved.add(row * width + col)
            }
        }
    }
    const reserveNear = ({ x, y }) =>
        reserve({
            x: x - tilewidth,
            y: y - tileheight,
            width: 2 * tilewidth,
            height: 2 * tileheight,
        })
    for (const passage of objects('Dungeon passages')) {
        reserve(passageBounds(passage))
        reserveNear({
            x: property(passage, 'arrivalX'),
            y: property(passage, 'arrivalY'),
        })
    }
    for (const collapse of collapses) {
        if (collapse.locationId === id) reserveNear(collapse.position)
        if (collapse.destinationLocationId === id)
            reserveNear(collapse.destination)
    }
    for (const secret of objects('Dungeon secrets')) {
        reserveNear(secret)
        for (const patch of JSON.parse(property(secret, 'tiles')))
            reserved.add(patch.index)
        const chest = property(secret, 'chest')
        if (chest !== undefined) reserveNear(JSON.parse(chest))
        const guards = property(secret, 'guards')
        if (guards !== undefined) {
            for (const guard of JSON.parse(guards)) reserveNear(guard)
        }
    }
    for (const obstacle of objects('Depth props')) reserve(obstacle)
    for (const object of objects('World interactions')) {
        reserve({ ...object, height: object.height + tileheight })
        if (object.type === 'door') {
            reserve({ ...object, y: object.y - tileheight, height: tileheight })
        }
    }
    for (const spawn of objects('Dungeon spawns')) reserveNear(spawn)
    for (const light of objects('Dungeon lights'))
        reserve({ ...light, width: 1, height: 1 })
    return reserved
}

export function passageBounds(passage) {
    const width = property(passage, 'triggerWidth')
    if (width !== undefined) {
        return {
            x: property(passage, 'triggerX'),
            y: property(passage, 'triggerY'),
            width,
            height: property(passage, 'triggerHeight'),
        }
    }
    const radius = property(passage, 'triggerRadius') ?? 7
    return {
        x: passage.x - radius,
        y: passage.y - radius,
        width: radius * 2,
        height: radius * 2,
    }
}
