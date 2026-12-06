import { constellationIds } from '../contracts/src/development.ts'
import { GENERATED_NPC_NAMES } from '../contracts/src/npcNames.ts'
import {
    DEBUG_COMBAT_CAVE_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
} from '../contracts/src/worldMapLabels.ts'
import {
    createDepthProps,
    pruneOverwrittenProps,
    recordProp,
} from './generate-depth.mjs'
import { debugDungeonEntrance } from './generate-debug-dungeons.mjs'
import { createDebugPonds } from './generate-debug-ponds.mjs'
import { dungeonTowerGroundCell, towerTileset } from './generate-dungeons.mjs'
import { pavingGid } from './generate-ground.mjs'
import { pondDecorationTilesets } from './generate-pond-life.mjs'
import { createHarvestMetadata } from './generate-resources.mjs'
import {
    mapMessageText,
    mapObjectContent,
    mapTextProperties,
} from './generate-sign-text.mjs'
import { createSurfaceLayer } from './generate-surfaces.mjs'

const width = 50
const height = 50
const tileSize = 16
const grassGid = 37
const signGid = 198
const caveDescriptions = {
    [DEBUG_COMBAT_CAVE_ID]: 'debugCombatCave.text',
    [DEBUG_PROCEDURAL_CAVE_ID]: 'debugProceduralCave.text',
}
const at = (x, y) => y * width + x
const blankLayer = () => Array(width * height).fill(0)
const property = (name, value, type = 'string') => ({ name, type, value })

export function generateDebugSurface(definition, dungeons, regionName) {
    const grass = Array(width * height).fill(grassGid)
    const terrain = blankLayer()
    const solid = blankLayer()
    const structures = blankLayer()
    const objects = blankLayer()
    const context = {
        at,
        width,
        height,
        objects,
        solid,
        structures,
        terrain,
        propPlacements: [],
    }
    const fence = (x, y, tile) => {
        objects[at(x, y)] = tile
        solid[at(x, y)] = 1
    }
    fenceRectangle(fence, 1, 8, 10, 15, (x, y) => x === 8 && y === 15)
    fenceRectangle(
        fence,
        1,
        17,
        10,
        23,
        (x, y) => x === 10 && y >= 19 && y <= 21
    )
    fenceRectangle(
        fence,
        14,
        8,
        23,
        23,
        (x, y) => x === 14 && y >= 12 && y <= 14
    )
    for (let x = 0; x < width; x++) terrain[at(x, 5)] = pavingGid
    for (let y = 5; y < height; y++) {
        terrain[at(11, y)] = pavingGid
        terrain[at(12, y)] = pavingGid
    }
    for (let x = 13; x <= 22; x++) terrain[at(x, 24)] = pavingGid

    const entrances = dungeons.map((dungeon, index) => {
        const x = 4 + index * 8
        const y = 3
        const tiles = []
        for (let dy = 0; dy < 3; dy++) {
            for (let dx = 0; dx < 3; dx++) {
                const cell = at(x + dx - 1, y + dy - 2)
                const tile =
                    towerTileset.firstgid +
                    dy * 9 +
                    dungeon.towerVariant * 3 +
                    dx
                tiles.push(tile)
                objects[cell] = tile
                solid[cell] = Number(dungeonTowerGroundCell(dx, dy))
            }
        }
        for (const dy of [0, 1]) terrain[at(x, y + dy)] = pavingGid
        recordProp(context, x - 1, y - 2, 3, 3, tiles, 'dungeon tower')
        return debugDungeonEntrance(dungeon, x, y, index)
    })

    const trainingAreaId = 'debug:combat-yard'
    const trainingText = mapObjectContent(
        'debugCombat.name',
        'debugCombat.text'
    )
    const signs = [
        [
            'orientation',
            mapObjectContent('debugOrientation.name', 'debugOrientation.text'),
            13,
            10,
        ],
        ['combat', trainingText, 10, 16],
        [
            'herbs',
            mapObjectContent('debugHerbs.name', 'debugHerbs.text'),
            13,
            14,
        ],
        [
            'savva',
            mapObjectContent('debugSavva.name', 'debugSavva.text'),
            11,
            19,
        ],
        ...dungeons.map(({ id, floorCount }, index) => [
            id,
            mapObjectContent(
                `${id}.name`,
                caveDescriptions[id] ?? `debugDungeon${floorCount}.text`
            ),
            3 + index * 8,
            4,
        ]),
        [
            'storage',
            mapObjectContent('debugStorage.name', 'debugStorage.text'),
            10,
            29,
        ],
        [
            'mastery',
            mapObjectContent('debugMastery.name', 'debugMastery.text'),
            13,
            24,
        ],
    ]
    const signObjects = signs.map(([id, content, x, y], index) => {
        objects[at(x, y)] = signGid
        return bounds(
            2000 + index,
            mapMessageText(content.nameKey),
            'sign',
            x,
            y,
            1,
            1,
            [
                property('interactionId', `debug:sign:${id}`),
                property('text', mapMessageText(content.textKey)),
                ...mapTextProperties(content),
            ]
        )
    })
    const bellText = mapObjectContent('bell.name', 'debugBell.text')
    const oven = debugOven(context, definition.id)
    // The ash grave and its two clues use the ordinary landmark and corpse art.
    objects[at(4, 18)] = signGid + 6
    objects[at(7, 19)] = signGid + 18
    const storage = stampDebugStorage(context)
    stampDebugForest(context)
    const ponds = createDebugPonds(context, definition.id)
    pruneOverwrittenProps(context)
    const depthProps = createDepthProps(context, definition.id)
    const harvest = createHarvestMetadata(
        {
            ...context,
            roads: terrain.map((tile) => tile === pavingGid),
            reserved: terrain.map((_, index) => {
                const x = index % width
                const y = Math.floor(index / width)
                return x < 24 || x > 46 || y < 37 || y > 45
            }),
        },
        definition.id,
        depthProps,
        []
    )
    return {
        compressionlevel: -1,
        height,
        infinite: false,
        layers: [
            tileLayer(1, 'Grass', grass),
            tileLayer(2, 'Paths and ponds', terrain),
            tileLayer(3, 'Collision', solid, false, [
                property('solid', true, 'bool'),
            ]),
            { ...createSurfaceLayer({ width, height, grass, terrain }), id: 4 },
            objectLayer(5, 'Depth props', depthProps),
            ...harvest,
            objectLayer(6, 'World interactions', [
                ...signObjects,
                ...storage.interactions,
                oven,
                ...ponds,
                ...masteryStones(),
                bounds(
                    2051,
                    mapMessageText(bellText.nameKey),
                    'bell',
                    17,
                    7,
                    1,
                    1,
                    [
                        property('interactionId', 'novogorod:memory-bell'),
                        property('text', mapMessageText(bellText.textKey)),
                        ...mapTextProperties(bellText),
                    ]
                ),
            ]),
            objectLayer(7, 'City anchors', [
                ...cityAnchors(),
                storage.chestAnchor,
                bounds(3050, 'Место пробуждения', 'city_area', 11, 11, 3, 4, [
                    property('anchorId', 'cemetery'),
                ]),
            ]),
            objectLayer(8, 'Dungeon passages', entrances),
            objectLayer(9, 'Ash refuge', ashRefuge()),
            objectLayer(10, 'Training grounds', [
                bounds(
                    40000,
                    mapMessageText(trainingText.nameKey),
                    'training_area',
                    2,
                    9,
                    8,
                    6,
                    [property('areaId', trainingAreaId)]
                ),
                point(
                    40001,
                    GENERATED_NPC_NAMES.trainingDummy[0],
                    'training_dummy',
                    7,
                    12,
                    [
                        property('areaId', trainingAreaId),
                        property('targetId', 'debug:training-dummy'),
                        property('visualId', 'training_dummy'),
                    ]
                ),
            ]),
        ],
        nextlayerid: 17,
        nextobjectid: 70_000 + dungeons.length,
        orientation: 'orthogonal',
        properties: [
            property('locationId', definition.id),
            property('locationName', definition.name),
            ...(definition.nameMessage === undefined
                ? []
                : [
                      property(
                          'locationNameMessageKey',
                          definition.nameMessage.key
                      ),
                  ]),
            property('regionName', regionName),
            property('biome', 'city'),
            property('dangerLevel', definition.dangerLevel, 'int'),
        ],
        renderorder: 'right-down',
        tileheight: tileSize,
        tilesets: [
            { firstgid: 1, source: 'tilesets/MysticWoods/fences.json' },
            { firstgid: grassGid, source: 'tilesets/MysticWoods/grass.json' },
            { firstgid: 38, source: 'tilesets/MysticWoods/plains.json' },
            { firstgid: 110, source: 'tilesets/MysticWoods/water.json' },
            { firstgid: signGid, source: 'tilesets/MysticWoods/objects.json' },
            ...pondDecorationTilesets,
            { firstgid: 512, source: 'tilesets/KenneyTinyTown/town.json' },
            { firstgid: pavingGid, source: 'tilesets/Novogorod/paving.json' },
            towerTileset,
        ],
        tilewidth: tileSize,
        type: 'map',
        width,
    }
}

function masteryStones() {
    return constellationIds.map((id, index) =>
        bounds(
            2100 + index,
            id,
            'mastery_stone',
            14 + (index % 5) * 2,
            25 + Math.floor(index / 5) * 2,
            1,
            1,
            [
                property('interactionId', `debug:mastery:${id}`),
                property('constellationId', id),
            ]
        )
    )
}

function stampDebugStorage(context) {
    const { at, terrain, solid, objects } = context
    for (let x = 2; x < 11; x++) terrain[at(x, 30)] = pavingGid
    const chestX = 2
    const chestY = 28
    return {
        chestAnchor: point(
            3051,
            'debug.storage.chest',
            'city_anchor',
            chestX,
            chestY,
            [property('anchorId', 'debug.storage.chest')]
        ),
        interactions: [
            ['jar', 'jar', 5, 28, 4, ['grain', 'wheat_seed', 'herbs']],
            ['tub', 'tub', 8, 28, 1, ['food', 'fiber', 'sapling']],
            ['dresser', 'dresser', 2, 32, 2, ['boots', 'torch', 'lantern']],
            ['barrel', 'barrel', 5, 32, 3, ['wood', 'brushwood']],
            ['crate', 'crate', 8, 32, 5, Array(17).fill('wood')],
            [
                'cooking',
                'crate',
                10,
                28,
                5,
                [
                    ...Array.from({ length: 12 }, () => ['grain', 9]),
                    'wood',
                    'wood',
                    'wood',
                    ['herbs', 2],
                    ['magical_herb', 2],
                    ['common_herb', 3],
                    'food',
                    'food',
                ],
            ],
        ].map(([key, kind, x, y, tile, contents], index) => {
            const id = `debug:storage:${key}`
            const gid = signGid + tile
            const cell = at(x, y)
            objects[cell] = gid
            solid[cell] = 1
            recordProp(context, x, y, 1, 1, [gid], kind)
            context.propPlacements.at(-1).semanticId = id
            const content = mapObjectContent(`${kind}.name`)
            const name = mapMessageText(content.nameKey)
            return bounds(2080 + index, name, kind, x, y, 1, 1, [
                property('action', 'open'),
                property('interactionId', id),
                property('propId', id),
                property('text', name),
                property(
                    'contents',
                    JSON.stringify(
                        contents.map((item) => {
                            const [itemId, quantity = 1] =
                                typeof item === 'string' ? [item] : item
                            return { itemId, quantity }
                        })
                    )
                ),
                ...mapTextProperties(content),
            ])
        }),
    }
}

function debugOven({ at, solid }, locationId) {
    const x = 24
    const y = 6
    solid[at(x, y)] = 1
    solid[at(x + 1, y)] = 1
    const content = mapObjectContent('oven.name')
    return bounds(2052, mapMessageText(content.nameKey), 'oven', x, y, 2, 1, [
        property('interactionId', `${locationId}:oven:bakery`),
        ...mapTextProperties(content),
    ])
}

function stampDebugForest(context) {
    const { at, objects, solid } = context
    function tree(x, y, columns, rows, tiles, profile) {
        tiles.forEach((gid, index) => {
            const row = Math.floor(index / columns)
            const cell = at(x + (index % columns), y + row)
            objects[cell] = gid
            if (row >= rows - (columns === 1 ? 1 : 2)) solid[cell] = 1
        })
        recordProp(context, x, y, columns, rows, tiles, 'tree', profile)
    }
    for (const [x, y, column, row] of [
        [27, 37, 0, 5],
        [34, 37, 0, 9],
        [41, 38, 3, 5],
        [31, 42, 3, 9],
    ]) {
        const tiles = Array.from(
            { length: 12 },
            (_, index) =>
                signGid +
                (row + Math.floor(index / 3)) * 16 +
                column +
                (index % 3)
        )
        tree(x, y, 3, 4, tiles, column === 3 ? 'apple' : 'forest')
    }
    tree(38, 43, 1, 2, [516, 528], 'pine')
    tree(44, 44, 1, 2, [516, 528], 'pine')
}

function fenceRectangle(fence, left, top, right, bottom, open = () => false) {
    fence(left, top, 2)
    fence(right, top, 4)
    fence(left, bottom, 10)
    fence(right, bottom, 12)
    for (let x = left + 1; x < right; x++) {
        if (!open(x, top)) fence(x, top, 15)
        if (!open(x, bottom)) fence(x, bottom, 15)
    }
    for (let y = top + 1; y < bottom; y++) {
        if (!open(left, y)) fence(left, y, 5)
        if (!open(right, y)) fence(right, y, 5)
    }
}

function cityAnchors() {
    return [
        ['spawn.grave-1', 12, 12],
        ['spawn.grave-2', 13, 12],
        ['spawn.grave-3', 11, 13],
        ['spawn.grave-4', 12, 13],
        ['service.shop', 3, 6],
        ['service.guild', 7, 6],
        ['service.debug-merchant', 11, 6],
        ['service.chapel', 17, 6],
        ['service.herbalist', 21, 6],
        ['resident.vera', 15, 6],
        ['service.baker', 23, 6],
    ].map(([id, x, y], index) =>
        point(3000 + index, id, 'city_anchor', x, y, [property('anchorId', id)])
    )
}

function ashRefuge() {
    const clue = (id, name, x, y, kind, text) =>
        point(id, name, 'landmark', x, y, [
            property('kind', kind),
            property('ashClue', text),
        ])
    return [
        point(69000, 'Убежище Саввы', 'ash_home', 5, 19),
        point(69001, 'Сундук в убежище', 'ash_chest', 4, 20, [
            property('chestId', 'debug:ash-chest'),
        ]),
        clue(
            69002,
            'Плита с именами',
            4,
            18,
            'ash_headstone',
            'На надгробной плите читается имя дозорного Мирона.'
        ),
        clue(
            69003,
            'Старая могила',
            6,
            20,
            'ash_grave',
            'На пряжке в старой могиле выбито имя дозорного Радомира.'
        ),
        clue(
            69004,
            'Обвалившийся проход',
            7,
            19,
            'ash_collapse',
            'В записи Глеба сказано, что сторожевой колокол так и не подал сигнал о смене дозора.'
        ),
    ]
}

function tileLayer(id, name, data, visible = true, properties = []) {
    return {
        id,
        name,
        type: 'tilelayer',
        data,
        height,
        width,
        opacity: 1,
        visible,
        properties,
        x: 0,
        y: 0,
    }
}

function objectLayer(id, name, objects) {
    return {
        id,
        name,
        type: 'objectgroup',
        objects,
        visible: true,
        opacity: 1,
        draworder: 'topdown',
    }
}

function point(id, name, type, x, y, properties = []) {
    return {
        ...bounds(id, name, type, x, y, 0, 0, properties),
        x: (x + 0.5) * tileSize,
        y: (y + 0.5) * tileSize,
        point: true,
    }
}

function bounds(id, name, type, x, y, w, h, properties) {
    return {
        id,
        name,
        type,
        x: x * tileSize,
        y: y * tileSize,
        width: w * tileSize,
        height: h * tileSize,
        visible: true,
        rotation: 0,
        properties,
    }
}
