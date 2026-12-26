export const wideStairSides = ['north', 'east', 'south', 'west']
export const wideStairGid = 3200
export const wideAscentGid = 3392

const directions = {
    north: [0, 1],
    east: [-1, 0],
    south: [0, -1],
    west: [1, 0],
}

export function wideStairShape(room, { at }, entrySide, start) {
    const [dx, dy] = directions[entrySide]
    const x = dx ? (dx > 0 ? room.x + room.width : room.x - 1) : room.x + start
    const y = dy ? (dy > 0 ? room.y + room.height : room.y - 1) : room.y + start
    const cell = (across, depth) =>
        at(
            x + dx * depth + Math.abs(dy) * across,
            y + dy * depth + Math.abs(dx) * across
        )
    const frontX = x + Math.abs(dy) / 2
    const frontY = y + Math.abs(dx) / 2
    const arch = [cell(0, 1), cell(1, 1), cell(0, 0), cell(1, 0)]
    const backing = [cell(0, 2), cell(1, 2)]
    const flanks = [
        [cell(-1, 0), cell(-1, 1)],
        [cell(2, 0), cell(2, 1)],
    ]
    return {
        room,
        entrySide,
        x: frontX,
        y: frontY,
        arrivalX: frontX - dx,
        arrivalY: frontY - dy,
        approach: [cell(0, -1), cell(1, -1)],
        arch,
        wall: [...backing, ...flanks.flat()],
    }
}

export function naturalWideStair(rooms, grid, sides, reserved = new Set()) {
    for (const room of rooms) {
        for (const side of sides) {
            const span = directions[side][0] === 0 ? room.width : room.height
            const offsets = Array.from(
                { length: span - 1 },
                (_, index) => index
            )
            const distance = (offset) =>
                Math.abs(offset - Math.floor(span / 2) + 0.5)
            offsets.sort((a, b) => distance(a) - distance(b))
            for (const offset of offsets) {
                const stair = wideStairShape(room, grid, side, offset)
                if (
                    stair.approach.every((cell) => grid.solid[cell] === 0) &&
                    [...stair.arch, ...stair.wall].every(
                        (cell) => grid.solid[cell] === 1
                    ) &&
                    [...stair.arch, ...stair.wall, ...stair.approach].every(
                        (cell) => !reserved.has(cell)
                    )
                ) {
                    return stair
                }
            }
        }
    }
}

export function stampWideStair(furnishings, width, { entrySide, arch, link }) {
    const up = link.direction === 'up'
    const columns = up ? 8 : 16
    // Ascents leave a row above the footprint. Descents occupy the right half of the old sheet.
    const base =
        (up ? wideAscentGid : wideStairGid) +
        8 +
        2 * wideStairSides.indexOf(entrySide)
    const origin = Math.min(...arch)
    const stampRow = (cell, gid) => {
        furnishings[cell] = gid
        furnishings[cell + 1] = gid + 1
    }
    if (up && (entrySide === 'west' || entrySide === 'east')) {
        // Only the artwork climbs the wall. The two solid cells stay outside the trigger.
        stampRow(origin - width, base - columns)
    }
    stampRow(origin, base)
    stampRow(origin + width, base + columns)
}
