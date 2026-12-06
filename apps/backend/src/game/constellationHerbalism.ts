import {
    ARTISAN_STARS,
    HEALING_PAIR_STAR,
    HERBALIST_STAR,
} from '@my-game-ratata/contracts'

import type { ConstellationStar } from './constellationDefinition'
import type { SkyPoint } from './constellationGeometry'

export { HEALING_PAIR_STAR, HERBALIST_STAR } from '@my-game-ratata/contracts'
export const herbPracticeThresholds = [4, 8, 16, 28] as const

const herbalist = {
    id: HERBALIST_STAR,
    name: 'Травник',
    description:
        'Ты различаешь травы, складываешь их по видам и избегаешь отравления при сборе.',
    english: [
        'Herbalist',
        'You can identify and stack herbs and avoid prolonged poisoning when gathering.',
    ],
} as const

const branches = {
    poisonous: [
        {
            id: 'artisan.herbalist_safe_touch',
            name: 'Безопасный сбор',
            description:
                'Ядовитые травы больше не наносят мгновенный урон при сборе.',
            english: [
                'Safe touch',
                'Gathering poisonous herbs no longer deals immediate damage.',
            ],
        },
        {
            id: 'artisan.herbalist_safe_carry',
            name: 'Безопасная ноша',
            description: 'Ядовитые травы в рюкзаке больше не отравляют.',
            english: [
                'Safe carrying',
                'Poisonous herbs in your bag no longer poison you.',
            ],
        },
        {
            id: 'artisan.herbalist_careful_harvest',
            name: 'Аккуратность',
            description: 'Ты получаешь две ядовитые травы за сбор.',
            english: [
                'Careful harvest',
                'You gather two poisonous herbs at a time.',
            ],
        },
        {
            id: 'artisan.herbalist_poisonous_trio',
            name: 'Удачный сбор',
            description:
                'Ты получаешь три ядовитые травы с вероятностью 40%, иначе две.',
            english: [
                'Lucky harvest',
                'You have a 40% chance to gather three poisonous herbs, and otherwise gather two.',
            ],
        },
    ],
    healing: [
        {
            id: HEALING_PAIR_STAR,
            name: 'Лечебная пара',
            description: 'Ты получаешь две лечебные травы с вероятностью 80%.',
            english: [
                'Medicinal pair',
                'You have an 80% chance to gather two medicinal herbs.',
            ],
        },
        {
            id: 'artisan.herbalist_healing_trio',
            name: 'Богатый сбор',
            description:
                'Ты получаешь три лечебные травы с вероятностью 40%, две с вероятностью 40% и одну с вероятностью 20%.',
            english: [
                'Bountiful harvest',
                'You gather three medicinal herbs 40% of the time, two 40% of the time, and one 20% of the time.',
            ],
        },
    ],
    common: [
        {
            id: 'artisan.herbalist_grass_handful',
            name: 'Горсть травы',
            description: 'Ты получаешь пять простых трав за сбор.',
            english: [
                'Handful of grass',
                'You gather five common herbs at a time.',
            ],
        },
        {
            id: 'artisan.herbalist_grass_bunch',
            name: 'Пучок травы',
            description: 'Ты получаешь десять простых трав за сбор.',
            english: [
                'Bunch of grass',
                'You gather ten common herbs at a time.',
            ],
        },
        {
            id: 'artisan.herbalist_grass_armful',
            name: 'Охапка травы',
            description: 'Ты получаешь пятнадцать простых трав за сбор.',
            english: [
                'Armful of grass',
                'You gather fifteen common herbs at a time.',
            ],
        },
        {
            id: 'artisan.herbalist_grass_stride',
            name: 'Трава под ногами',
            description:
                'Неподалёку простая трава собирается сама, пока ты идёшь.',
            english: [
                'Grass underfoot',
                'You automatically gather nearby common herbs as you walk.',
            ],
        },
    ],
} as const

export const herbStarBranches = {
    poisonous: branches.poisonous.map(({ id }) => id),
    healing: branches.healing.map(({ id }) => id),
    common: branches.common.map(({ id }) => id),
    magical: [],
} as const

const definitions = [
    { ...herbalist, parents: [ARTISAN_STARS.root] },
    ...Object.values(branches).flatMap((branch) =>
        branch.map((star, index) => ({
            ...star,
            parents: [branch[index - 1]?.id ?? HERBALIST_STAR],
        }))
    ),
]
export const herbalismStars: ConstellationStar[] = definitions.map(
    ({ id, name, description, parents }) => ({
        id,
        name,
        description,
        parents,
        acquisition: 'event',
        minimumLevel: 0,
        constellationId: 'artisan',
        evidence: [],
        kind: 'passive',
        effectType: 'passive',
    })
)
export const herbalismEnglishText = Object.fromEntries(
    definitions.map(({ id, english }) => [id, english])
)
export const herbalismTemplatePositions: Readonly<Record<string, SkyPoint>> = {
    [HERBALIST_STAR]: { x: 245, y: 210 },
    ...Object.fromEntries(
        branches.poisonous.map(({ id }, index) => [
            id,
            { x: 485 + 220 * index, y: 120 - 105 * index },
        ])
    ),
    ...Object.fromEntries(
        branches.healing.map(({ id }, index) => [
            id,
            { x: 550 + 260 * index, y: 360 + 85 * index },
        ])
    ),
    ...Object.fromEntries(
        branches.common.map(({ id }, index) => [
            id,
            { x: 255 + 165 * index, y: 490 + 225 * index },
        ])
    ),
}
