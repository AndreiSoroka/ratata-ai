import { CARTOGRAPHY_STARS as stars } from '@my-game-ratata/contracts'

import type { ConstellationStar } from './constellationDefinition'
import type { StarText } from './constellationEnglishText'

export const cartographyPath = {
    id: 'cartography',
    name: 'Картограф',
    description: 'Зарисовывает местность и определяет своё положение на карте.',
    color: '#e1be75',
} as const

const branches = [
    [
        stars.fast,
        stars.root,
        'Быстрое перо',
        'Зарисовка обзора занимает две секунды.',
        'Quick Quill',
        'Surveying a viewpoint takes two seconds.',
    ],
    [
        stars.eye,
        stars.fast,
        'Верный глаз',
        'Для карты области достаточно двух точек обзора.',
        'Sure Eye',
        'Two viewpoints are enough to map an area.',
    ],
    [
        stars.master,
        stars.eye,
        'Рука мастера',
        'Зарисовка обзора занимает одну секунду.',
        'Master Hand',
        'Surveying a viewpoint takes one second.',
    ],
    [
        stars.copy,
        stars.root,
        'Переписчик',
        'Изготавливает копии карт.',
        'Copyist',
        'Make copies of maps.',
    ],
    [
        stars.merge,
        stars.copy,
        'Составитель атласов',
        'Объединяет совместимые карты на новом листе.',
        'Atlas Compiler',
        'Combine compatible maps on a fresh sheet.',
    ],
    [
        stars.dungeon,
        stars.root,
        'Подземный чертёж',
        'Отмечает подземелья на отдельных листах.',
        'Underground Plans',
        'Chart dungeons on separate sheets.',
    ],
    [
        stars.sketch,
        stars.dungeon,
        'Быстрый набросок',
        'Зарисовка комнаты занимает полсекунды.',
        'Quick Sketch',
        'Sketch a room in half a second.',
    ],
    [
        stars.ink,
        stars.sketch,
        'Знаток лабиринтов',
        'Подземная зарисовка требует вдвое меньше чернил.',
        'Labyrinth Expert',
        'Spend half as much ink on dungeon sketches.',
    ],
] as const

export const cartographyStars: ConstellationStar[] = branches.map(
    ([id, parent, name, description]) => ({
        id,
        name,
        description,
        constellationId: 'cartography',
        parents: [parent],
        minimumLevel: 0,
        evidence: [],
        acquisition: 'event',
        kind: 'passive',
        effectType: 'passive',
    })
)

export const cartographyEnglishText: Record<string, StarText> = {
    [stars.root]: [
        'Cartographer',
        'Sketch terrain and locate yourself on a map.',
    ],
    ...Object.fromEntries(
        branches.map(([id, , , , name, description]) => [
            id,
            [name, description],
        ])
    ),
}

export const cartographyTemplatePositions = {
    [stars.root]: { x: 0, y: 0 },
    [stars.fast]: { x: -330, y: 210 },
    [stars.eye]: { x: -570, y: 310 },
    [stars.master]: { x: -770, y: 520 },
    [stars.copy]: { x: 20, y: -320 },
    [stars.merge]: { x: -90, y: -610 },
    [stars.dungeon]: { x: 350, y: 130 },
    [stars.sketch]: { x: 570, y: 350 },
    [stars.ink]: { x: 840, y: 480 },
}
