import type {
    CartographyArea,
    CartographyFloor,
    CartographyMapSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { characterFixture, worldFixture } from './characterFixture'

const width = 32
const height = 26
type Point = [number, number]
const cells = (points: Point[]) => points.map(([x, y]) => y * width + x)

// Each cell in these small drawings represents roughly three world tiles.
function road([x, y]: Point, ...turns: Point[]) {
    const points: Point[] = [[x, y]]
    for (const [endX, endY] of turns) {
        while (x !== endX || y !== endY) {
            if (x !== endX) x += Math.sign(endX - x)
            else y += Math.sign(endY - y)
            points.push([x, y])
        }
    }
    return cells(points)
}

function patch(x: number, y: number, rx: number, ry: number) {
    const points: Point[] = []
    for (let dy = -ry; dy <= ry; dy++)
        for (let dx = -rx; dx <= rx; dx++)
            if ((dx / rx) ** 2 + (dy / ry) ** 2 <= 1) points.push([x + dx, y + dy])
    return cells(points.filter(([col, row]) => col >= 0 && col < width && row >= 0 && row < height))
}

function river(x: number, y: number, w: number, h: number) {
    return Array.from({ length: w * h }, (_, i) => (y + Math.floor(i / w)) * width + x + (i % w))
}

export const sampleCity: CartographyArea = {
    id: 'map-2-2',
    name: 'Новогород',
    row: 2,
    column: 2,
    drawing: {
        width,
        height,
        road: [
            ...road([0, 13], [31, 13]),
            ...road([16, 0], [16, 25]),
            ...road([10, 9], [22, 17], [10, 9]),
        ],
        water: patch(25, 20, 3, 2),
        trees: [...patch(6, 6, 4, 3), ...patch(4, 8, 2, 2)],
        symbols: [
            { kind: 'town', x: 16, y: 13 },
            { kind: 'building', x: 10, y: 17 },
            { kind: 'building', x: 13, y: 20 },
        ],
    },
}
const northernOutskirts: CartographyArea = {
    id: 'map-2-1',
    name: 'Северные предместья',
    row: 1,
    column: 2,
    drawing: {
        width,
        height,
        road: [
            ...road([0, 14], [6, 13], [10, 12], [21, 11], [31, 11]),
            ...road([18, 0], [18, 5], [17, 8], [15, 17], [16, 25]),
            ...road([8, 13], [8, 20], [5, 20]),
        ],
        water: [
            ...patch(26, 18, 3, 4),
            ...river(0, 9, 10, 2),
            ...river(10, 8, 2, 2),
            ...river(12, 7, 2, 2),
            ...river(14, 6, 9, 2),
            ...river(23, 7, 4, 2),
            ...river(27, 8, 5, 2),
        ],
        trees: [...patch(6, 4, 5, 3), ...patch(10, 4, 3, 2)],
        symbols: [{ kind: 'building', x: 5, y: 20 }],
    },
}
const easternGardens: CartographyArea = {
    id: 'map-3-2',
    name: 'Восточные сады',
    row: 2,
    column: 3,
    drawing: {
        width,
        height,
        road: [
            ...road([0, 13], [8, 14], [14, 16], [18, 16]),
            ...road([14, 0], [14, 5], [15, 7], [18, 20], [17, 25]),
            ...road([18, 9], [24, 6]),
        ],
        water: [
            ...river(3, 0, 2, 4),
            ...river(2, 4, 2, 7),
            ...river(3, 11, 2, 9),
            ...patch(7, 19, 4, 3),
            ...patch(31, 19, 6, 4),
        ],
        trees: [...patch(8, 6, 3, 4), ...patch(22, 21, 2, 2)],
        symbols: [{ kind: 'dungeon', x: 24, y: 6 }],
    },
}
const easternRoad: CartographyArea = {
    id: 'map-4-2',
    name: 'Восточный тракт',
    row: 2,
    column: 4,
    drawing: {
        width,
        height,
        road: [
            ...road([17, 0], [17, 5], [13, 12], [14, 15], [16, 25]),
            ...road([14, 14], [23, 18], [26, 18]),
        ],
        water: patch(0, 19, 5, 4),
        trees: [...patch(9, 21, 3, 2), ...patch(24, 7, 4, 4)],
        symbols: [
            { kind: 'dungeon', x: 10, y: 11 },
            { kind: 'mine', x: 24, y: 12 },
            { kind: 'ruins', x: 7, y: 5 },
        ],
    },
}
// Expand the small regional sketch into world tiles for the bridge detail stories.
function detailedCells(sketch: number[]) {
    return sketch.flatMap((cell) => {
        const corner = Math.floor(cell / width) * 9 * width + (cell % width) * 3
        return Array.from({ length: 9 }, (_, i) => corner + Math.floor(i / 3) * width * 3 + (i % 3))
    })
}

export const forgottenBarrows: CartographyArea = {
    id: 'map-3-1',
    name: 'Забытые курганы',
    row: 1,
    column: 3,
    drawing: {
        width: width * 3,
        height: height * 3,
        road: detailedCells([
            ...road([0, 11], [9, 12], [14, 13], [20, 14], [23, 15], [31, 15]),
            ...road([15, 0], [15, 7], [12, 14], [13, 18], [14, 25]),
            ...road([21, 14], [21, 6], [26, 6]),
        ]),
        water: detailedCells([
            ...river(0, 8, 7, 2),
            ...river(5, 10, 2, 6),
            ...river(4, 16, 2, 4),
            ...river(3, 20, 2, 6),
        ]),
        trees: detailedCells([...patch(9, 19, 2, 3), ...patch(24, 21, 5, 2)]),
        symbols: [{ kind: 'ruins', x: 78, y: 18 }],
    },
}

export const sampleDungeon: CartographyFloor = {
    id: 'dungeon-demo-floor-1',
    floor: 1,
    width,
    height,
    roomCount: 6,
    rooms: [
        { id: 'gate', bounds: { x: 3, y: 6, width: 7, height: 7 } },
        { id: 'hall', bounds: { x: 17, y: 3, width: 9, height: 12 } },
        { id: 'secret', bounds: { x: 15, y: 19, width: 6, height: 4 }, secret: true },
    ],
    corridors: cells([
        [10, 9],
        [11, 9],
        [12, 9],
        [13, 9],
        [14, 9],
        [15, 9],
        [16, 9],
        [18, 15],
        [18, 16],
        [18, 17],
        [18, 18],
    ]),
}
const sheet: CartographyMapSnapshot = {
    instanceId: 'sheet-1',
    key: 'surface',
    kind: 'surface',
    name: 'Земли Новогорода',
    author: 'Нестор',
    coverage: 5,
    revision: 1,
    areas: [sampleCity, northernOutskirts, easternGardens, easternRoad, forgottenBarrows],
    floors: [],
    stairs: [],
    observations: {},
}

export function atlasFixture(learned = true, area = sampleCity) {
    const { width, height } = area.drawing
    const player = characterFixture('Картограф', {
        inventory: [{ itemId: 'cartographic_map', instanceId: sheet.instanceId }],
    })
    const snapshot: WorldSnapshot = {
        ...worldFixture([player]),
        location: {
            id: area.id,
            name: area.name,
            column: area.column,
            row: area.row,
            columns: 5,
            rows: 5,
            biome: area.id === sampleCity.id ? 'city' : 'wilds',
            regionName: 'Земли Новогорода',
            dangerLevel: 0,
            map: {
                id: area.id,
                width,
                height,
                tileWidth: 16,
                tileHeight: 16,
                worldWidth: width * 16,
                worldHeight: height * 16,
                solidLayerNames: [],
                asset: { url: '/fixture', revision: '1' },
            },
        },
        cartography: {
            learned,
            canCopy: learned,
            canMerge: false,
            columns: 5,
            rows: 5,
            maps: [sheet],
            surveys: [],
            ...(learned && {
                pose: { locationId: area.id, position: { x: width / 2, y: height / 2 + 2 } },
            }),
        },
    }
    return { player, snapshot }
}
