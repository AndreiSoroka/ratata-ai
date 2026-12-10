import type {
    CartographyArea,
    CartographyFloor,
    CartographyMapSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { characterFixture, worldFixture } from './characterFixture'

const width = 32
const height = 26
const cells = (points: [number, number][]) => points.map(([x, y]) => y * width + x)
const river = Array.from(
    { length: height },
    (_, y) => [23 + Math.floor(y / 6), y] as [number, number]
)
const forests = Array.from(
    { length: 60 },
    (_, i) => [2 + (i % 10), 3 + Math.floor(i / 10)] as [number, number]
)
const road = Array.from(
    { length: width },
    (_, x) => [x, 13 + Math.floor(x / 8)] as [number, number]
)

export const sampleCity: CartographyArea = {
    id: 'map-2-2',
    name: 'Новогород',
    row: 2,
    column: 2,
    drawing: {
        width,
        height,
        road: cells(road),
        water: cells(river),
        trees: cells(forests),
        symbols: [
            { kind: 'town', x: 16, y: 13 },
            { kind: 'building', x: 10, y: 17 },
            { kind: 'building', x: 13, y: 20 },
        ],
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
    coverage: 3,
    revision: 1,
    areas: [
        sampleCity,
        { ...sampleCity, id: 'map-2-1', row: 1, name: 'Северные предместья' },
        { ...sampleCity, id: 'map-3-2', column: 3, name: 'Восточные сады' },
    ],
    floors: [],
    stairs: [],
    observations: {},
}

export function atlasFixture(learned = true) {
    const player = characterFixture('Картограф', {
        inventory: [{ itemId: 'cartographic_map', instanceId: sheet.instanceId }],
    })
    const snapshot: WorldSnapshot = {
        ...worldFixture([player]),
        location: {
            id: 'map-2-2',
            name: 'Новогород',
            column: 2,
            row: 2,
            columns: 5,
            rows: 5,
            biome: 'city',
            regionName: 'Земли Новогорода',
            dangerLevel: 0,
            map: {
                id: 'map-2-2',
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
            canSketchRoom: false,
            ...(learned && { pose: { locationId: 'map-2-2', position: { x: 16, y: 15 } } }),
        },
    }
    return { player, snapshot }
}
