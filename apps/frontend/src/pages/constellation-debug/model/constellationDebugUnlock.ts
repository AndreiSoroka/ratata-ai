import {
    ABILITY_DEFINITIONS,
    ARTISAN_BRANCH_NAMES,
    ARTISAN_MINING_FINAL_STARS,
    ARTISAN_STARS,
    artisanBranchForStar,
    COOKING_STARS,
    formatMasteryExperience,
    HERB_ITEM_IDS,
    type HeroClass,
    ITEM_DEFINITIONS,
    MASTERY_NAMES,
    masteryTotalExperience,
} from '@my-game-ratata/contracts'

import { stealthRequirementLabel } from '@/entities/constellations'
import { tGame } from '@/shared/lib/i18n'

import {
    constructionStars,
    cookPracticeThresholds,
    costsConstellationOpening,
    farmPracticeThresholds,
    fullConstellationCatalog,
    magicLevelAbilities,
    minimumConstellationLevel,
    slimeCombatStars,
    slimeHerbStars,
} from '../api/constellationRules'
import { debugStarName } from './constellationDebugData'
import { constellationBuildParents } from './constellationMasteryPlan'

export interface ConstellationUnlockDescription {
    conditions: string[]
    chanceBoosts: string[]
}
const eventConditions: Record<string, string[]> = {
    ...Object.fromEntries(
        Object.entries(farmPracticeThresholds).map(([id, count]) => [
            id,
            [`Число успешных посевов и число успешных жатв должны достичь ${count}.`],
        ])
    ),
    'arrow.moving_shot': ['Открывается автоматически на 4-м уровне Стрелы без расхода открытия.'],
    'prayer.martyr': [
        'Уровень Чудес от 0 до 2: до третьего уровня.',
        'Пять последовательных циклов: получить реальный вражеский урон по HP, затем полезно вылечить себя молитвой.',
        'Другие осмысленные действия прерывают последовательность. Тики одного применения считаются одним самолечением; урон манекенам и искусственные раны не засчитываются.',
        'Открывается сразу по событию, без расхода открытия. Однажды полученный навык сохраняется при дальнейшем росте Чудес.',
    ],
    'prayer.last_light': [
        'Открыты «Тёплый дар» и «Прислушаться к телу».',
        'До полезной молитвы у молящегося меньше 20% HP из-за учтённых вражеских ран.',
        'Завершено полезное лечение или воскрешение. Звезда открывается сразу по событию, без случайного выбора.',
    ],
    'magic.runic_echo': [
        'Открыты «Яркая искра» и «Твёрдая рука».',
        'После полезного попадания боевым заклинанием — полезное попадание Быстрым выстрелом по той же цели за 5 секунд.',
        'Тренировочные цели не засчитываются. Звезда открывается сразу по событию, без случайного выбора.',
    ],
    'life.breath': [
        'Накоплено восстановление энергии после успешного сбора ресурсов, посева, посадки деревьев или полезных боевых действий. Объём должен достигнуть тройного базового запаса энергии.',
        'Звезда открывается автоматически при выполнении всех условий и не расходует открытие.',
    ],
}
const cookingCounts = new Map<string, number>(Object.entries(cookPracticeThresholds))
const evidenceNames: Record<string, string> = {
    swordsmanship: 'удары клинком',
    arcana: 'полезные заклинания',
    barrier: 'поглощение вражеского урона',
    fireball: 'попадания Огненной стрелой',
    greater_fireball: 'попадания Большим огненным шаром',
    chains: 'полезные Оковы',
    marksmanship: 'попадания стрелой',
    quick_shot: 'полезные попадания Быстрым выстрелом',
    sniper_shot: 'полезные попадания Снайперским выстрелом',
    moving_shot: 'полезные попадания Быстрым выстрелом на ходу',
    gift: 'полезное лечение',
    harm: 'урон Кары',
    purify: 'шаги очищения могил',
    wound: 'вражеские раны',
    recovery: 'восстановление после вражеских ран',
    stealth: 'учтённое скрытное перемещение',
    theft: 'успешные кражи',
}

/** Shared requirements are the source of truth; debug text does not grant progression. */
export function describeConstellationUnlock(
    nodeId: string,
    heroClass?: HeroClass
): ConstellationUnlockDescription {
    const node = fullConstellationCatalog.find((entry) => entry.id === nodeId)
    if (!node) return { conditions: [], chanceBoosts: [] }
    if (node.stealthProfile)
        return { conditions: [stealthRequirementLabel(node.stealthProfile)], chanceBoosts: [] }
    const minimum = minimumConstellationLevel(nodeId, heroClass)
    const branch = artisanBranchForStar(nodeId)
    const conditions: string[] = []
    if (branch !== undefined) {
        const total = formatMasteryExperience(masteryTotalExperience(minimum))
        conditions.push(
            `Ветка «${ARTISAN_BRANCH_NAMES[branch]}»: накоплено ${total} XP за своё ремесло.`
        )
    } else if (minimum > 0)
        conditions.push(`${MASTERY_NAMES[node.constellationId]}: уровень не ниже ${minimum}.`)
    const parents = constellationBuildParents(nodeId)
    if (parents.length && nodeId !== COOKING_STARS.root)
        conditions.push(
            tGame('game.constellationDebug.unlockedPrerequisites', {
                names: parents
                    .map((id) =>
                        tGame('game.constellationDebug.quotedStar', {
                            name: debugStarName(
                                id,
                                fullConstellationCatalog.find((entry) => entry.id === id)?.name
                            ),
                        })
                    )
                    .join(', '),
            })
        )
    const species = speciesUnlockConditions(node)
    if (species !== undefined) return { conditions: [...conditions, ...species], chanceBoosts: [] }
    if (node.ability)
        conditions.push(`Изучена способность «${ABILITY_DEFINITIONS[node.ability].name}».`)
    if (branch === undefined)
        conditions.push(...acquisitionConditions(nodeId, node.acquisition, heroClass))
    if (ARTISAN_MINING_FINAL_STARS.some((id) => id === nodeId)) {
        conditions.push(
            'На 4-м уровне Каменщика открывается одна из двух звёзд с равным шансом. Вторая открывается на 5-м уровне.'
        )
    }
    return { conditions, chanceBoosts: openingBoosts(node, heroClass) }
}

function openingBoosts(node: (typeof fullConstellationCatalog)[number], heroClass?: HeroClass) {
    if (!costsConstellationOpening(node, heroClass) || !node.evidence.length) return []
    return [
        `Вес повышают: ${node.evidence.map((id) => evidenceNames[id] ?? id).join(', ')}.`,
        'Вес = 1 + min(5, число учтённых событий). Он применяется только после выполнения всех обязательных условий.',
    ]
}

function speciesUnlockConditions(node: (typeof fullConstellationCatalog)[number]) {
    if (node.constellationId === 'fat_zombie') {
        return [
            node.acquisition === 'root'
                ? 'Открывается у Жирного зомби при появлении и входит в стартовый набор звёзд.'
                : 'Одна случайная доступная звезда открывается за каждое убийство живого противника. Часть звёзд открывается при появлении зомби в подземелье.',
        ]
    }
    if (node.constellationId !== 'slime') return undefined
    const herb = slimeHerbStars.find(({ id }) => id === node.id)
    if (herb !== undefined) {
        const name = ITEM_DEFINITIONS[HERB_ITEM_IDS[herb.herb]].name
        return [`Съедено не менее ${herb.required} ед. травы «${name}».`]
    }
    if (node.kind === 'root') return ['Открывается всем слизням при появлении.']
    const combatIndex = slimeCombatStars.findIndex(({ id }) => id === node.id)
    const conditions = ['Открывается автоматически на указанном уровне мастерства.']
    if (combatIndex >= 0 && combatIndex < 4)
        conditions.push(
            `Дикий слизень начинает с этой звездой в локации с опасностью ${combatIndex + 1} или выше.`
        )
    return conditions
}

function eventUnlockConditions(nodeId: string): string[] | undefined {
    if (nodeId === ARTISAN_STARS.root) return [tGame('game.constellationDebug.artisanRootPractice')]
    const construction = constructionStars.find(({ id }) => id === nodeId)
    if (construction)
        return [
            tGame(
                construction.track === 'planner'
                    ? 'game.constellationDebug.planningPracticeThreshold'
                    : 'game.constellationDebug.buildingPracticeThreshold',
                { count: construction.threshold }
            ),
        ]
    const cookingCount = cookingCounts.get(nodeId)
    if (cookingCount !== undefined)
        return [
            tGame('game.constellationDebug.cookingPracticeThreshold', { count: cookingCount }),
            ...(nodeId === COOKING_STARS.root
                ? [tGame('game.constellationDebug.cookingGrantsArtisan')]
                : []),
        ]
    return eventConditions[nodeId]
}

function acquisitionConditions(
    nodeId: string,
    acquisition: string,
    heroClass?: HeroClass
): string[] {
    if (nodeId === 'arrow.sniper_shot' && heroClass === 'ranger')
        return ['Следопыт получает Снайперский выстрел при создании без расхода открытия.']
    if (nodeId === 'life.root')
        return [
            'Корень открывается после первой учтённой вражеской раны или первого восстановления энергии, потраченной на успешную полевую работу.',
        ]
    const event = eventUnlockConditions(nodeId)
    if (event) return [...event]
    if (acquisition === 'root')
        return [
            'Корень открывается при получении соответствующей школы или первой учтённой практике. Стартовый класс получает свой корень сразу.',
        ]
    if (nodeId.endsWith('.revive'))
        return [
            heroClass === 'cleric'
                ? 'Клерик получает это расширение сразу после изучения своей молитвы.'
                : 'При достижении требуемого уровня расширение изученной молитвы открывается автоматически.',
        ]
    if (nodeId === 'magic.fireball')
        return [
            'Изучение у знающего учителя: живые дружественные персонажи в одной локации, прямая видимость, расстояние не больше 64 px.',
        ]
    if (nodeId === 'magic.greater_fireball')
        return [
            'Открывается автоматически после освоения Огненной стрелы и достижения требуемого уровня Магии.',
        ]
    if (magicLevelAbilities.some(([ability]) => nodeId === `magic.${ability}`))
        return ['Открывается автоматически при достижении требуемого уровня Магии.']
    return [
        'Есть накопленное открытие. Все условия обязательны: только после их выполнения звезда входит в случайный пул. Если подходящих звёзд нет, открытие сохраняется.',
    ]
}
