import {
    ARTISAN_LUMBER_RULES,
    ARTISAN_MINING_RULES,
    ARTISAN_MINING_STARS,
    ARTISAN_STARS,
    MASTERY_NAMES,
} from '@my-game-ratata/contracts'

import {
    cookingEnglishText,
    cookingTemplatePositions,
} from './constellationCooking'
import type { ConstellationStar } from './constellationDefinition'
import type { StarText } from './constellationEnglishText'
import {
    farmingEnglishText,
    farmingTemplatePositions,
} from './constellationFarming'
import type { SkyPoint } from './constellationGeometry'
import {
    herbalismEnglishText,
    herbalismStars,
    herbalismTemplatePositions,
} from './constellationHerbalism'
import {
    buildingBranch,
    constructionStars,
    planningBranch,
} from './constructionStars'
export const artisanPath = {
    id: 'artisan' as const,
    name: MASTERY_NAMES.artisan,
    description:
        'Исправным подходящим инструментом можно работать прямо из рюкзака.',
    color: '#dab583',
}

const { root, hand, economy, oneStrike, endurance } = ARTISAN_STARS
const energySavings = Math.round(
    (1 - ARTISAN_LUMBER_RULES.energyMultiplier) * 100
)
const energyBonus = ARTISAN_LUMBER_RULES.energyBonus

const lumberjack = [
    {
        id: hand,
        name: 'Мастерская рука',
        description: 'Для добычи бревна нужно два удара вместо трёх.',
        english: [
            'Skilled hand',
            'Harvesting a log takes two strikes instead of three.',
        ],
    },
    {
        id: economy,
        name: 'Экономный замах',
        description: `Удар при рубке дерева расходует на ${String(energySavings)}% меньше энергии.`,
        english: [
            'Efficient swing',
            `A strike while logging costs ${String(energySavings)}% less energy.`,
        ],
    },
    {
        id: oneStrike,
        name: 'Точный удар',
        description: 'Для добычи бревна достаточно одного удара.',
        english: ['Precise strike', 'Harvesting a log takes one strike.'],
    },
    {
        id: endurance,
        name: 'Рабочая выносливость',
        description: `Максимальный запас энергии увеличен на ${String(energyBonus)} единиц.`,
        english: [
            'Work endurance',
            `You gain ${String(energyBonus)} maximum energy.`,
        ],
    },
] as const

const miner = [
    {
        id: ARTISAN_MINING_STARS.hand,
        name: 'Твёрдая рука',
        description: 'Для добычи камня нужно три удара киркой вместо четырёх.',
        english: [
            'Steady hand',
            'Mining a stone takes three pickaxe strikes instead of four.',
        ],
    },
    {
        id: ARTISAN_MINING_STARS.economy,
        name: 'Экономный удар',
        description: 'Удар киркой по залежи расходует на 30% меньше энергии.',
        english: [
            'Efficient strike',
            'A pickaxe strike on a deposit costs 30% less energy.',
        ],
    },
    {
        id: ARTISAN_MINING_STARS.twoStrikes,
        name: 'Удар по трещине',
        description: 'Для добычи камня достаточно двух ударов киркой.',
        english: [
            'Strike the crack',
            'Mining a stone takes two pickaxe strikes.',
        ],
    },
    {
        id: ARTISAN_MINING_STARS.oreSight,
        name: 'Зоркий глаз на руду',
        description:
            'Шанс найти железную руду при добыче камня или в руднике выше на 10 процентных пунктов.',
        english: [
            'Keen Eye for Ore',
            'Finding iron ore in stone or at the mine is 10 percentage points more likely.',
        ],
    },
    {
        id: ARTISAN_MINING_STARS.endurance,
        name: 'Выносливость каменщика',
        description: `Максимальный запас энергии увеличен на ${String(ARTISAN_MINING_RULES.energyBonus)} единиц.`,
        english: [
            'Miner’s endurance',
            `You gain ${String(ARTISAN_MINING_RULES.energyBonus)} maximum energy.`,
        ],
    },
] as const

function branchStars(
    branch: ReadonlyArray<{ id: string; name: string; description: string }>
): ConstellationStar[] {
    return branch.map(({ id, name, description }, index) => ({
        acquisition: 'event',
        minimumLevel: index + 1,
        id,
        constellationId: artisanPath.id,
        name,
        description,
        parents: [branch[index - 1]?.id ?? root],
        evidence: [],
        kind: 'passive',
        effectType: 'passive',
    }))
}

const miningChoiceLevel = ARTISAN_MINING_RULES.finalChoiceLevel
const miningStars = branchStars(miner).map((node) =>
    node.minimumLevel >= miningChoiceLevel
        ? {
              ...node,
              minimumLevel: miningChoiceLevel,
              parents: [ARTISAN_MINING_STARS.twoStrikes],
          }
        : node
)
export const artisanStars = [
    ...branchStars(lumberjack),
    ...miningStars,
    ...herbalismStars,
]

export const artisanConstructionStars = [
    ...branchStars(planningBranch),
    ...branchStars(buildingBranch),
].map((node) => ({ ...node, minimumLevel: 0 }))
export const artisanEnglishText: Readonly<Record<string, StarText>> = {
    [root]: [
        'Artisan',
        'You can use a suitable tool in working condition straight from your backpack.',
    ],
    ...herbalismEnglishText,
    ...farmingEnglishText,
    ...cookingEnglishText,
    ...Object.fromEntries(
        [...lumberjack, ...miner, ...constructionStars].map(
            ({ id, english }) => [id, english]
        )
    ),
}

export const artisanTemplatePositions: Readonly<Record<string, SkyPoint>> = {
    [root]: { x: 0, y: 0 },
    ...herbalismTemplatePositions,
    ...Object.fromEntries(constructionStars.map((s) => [s.id, s.position])),
    ...farmingTemplatePositions,
    ...cookingTemplatePositions,
    [hand]: { x: 200, y: -190 },
    [economy]: { x: 275, y: -450 },
    [oneStrike]: { x: 185, y: -720 },
    [endurance]: { x: 360, y: -955 },
    [ARTISAN_MINING_STARS.hand]: { x: -235, y: 165 },
    [ARTISAN_MINING_STARS.economy]: { x: -340, y: 425 },
    [ARTISAN_MINING_STARS.twoStrikes]: { x: -550, y: 575 },
    [ARTISAN_MINING_STARS.endurance]: { x: -545, y: 860 },
    [ARTISAN_MINING_STARS.oreSight]: { x: -835, y: 655 },
}
