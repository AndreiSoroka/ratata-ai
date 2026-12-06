import {
    ARTISAN_LUMBER_RULES,
    ARTISAN_MINING_RULES,
    ARTISAN_MINING_STARS,
    ARTISAN_STARS,
    COOKING_DRY_STORE_MULTIPLIER,
    COOKING_HOT_DURATION_MS,
    COOKING_PRACTICED_CHANCE,
    COOKING_STARS,
    COOKING_STEADY_CHANCE,
    type CookingRecipeId,
    FARMING_RULES,
    MOVEMENT_RULES,
} from '@my-game-ratata/contracts'

import { itemName, tGame } from '@/shared/lib/i18n'

import { resolveConstellationBonuses } from '../../../../../backend/src/game/constellationBonuses'
import type { ConstellationStar } from '../../../../../backend/src/game/constellationCatalog'
import { FARMING_STARS } from '../../../../../backend/src/game/constellationFarming'
import { herbalismStars } from '../../../../../backend/src/game/constellationHerbalism'
import type { ConstellationBuildSummary } from './constellationBuildSummary'

const number = (value: number) =>
    new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 5 }).format(value)
const row = (label: string, value: string) => ({ label, value })
const percent = (value: number) => `${number(value * 100)}%`
type Bonuses = ReturnType<typeof resolveConstellationBonuses>
type Rows = ConstellationBuildSummary['rows']
type Builder = (bonuses: Bonuses) => Rows
const additive = (label: string, value: number) => [row(label, `+${percent(value)}`)]
const reduction = (label: string, value: number) => [row(label, `−${percent(value)}`)]
const theftEnergy = (b: Bonuses) => row('Расход энергии кражи', `−${b.theftEnergyDiscount} EN`)
const theftTempo = (b: Bonuses) => row('Общий кулдаун кражи', `−${b.theftCooldownDiscount} мс`)
const recipeUnlock =
    (id: CookingRecipeId): Builder =>
    () => [row(tGame('game.constellationFormula.ovenRecipe'), itemName(id))]
const contributions: Record<string, Builder> = {
    [ARTISAN_STARS.root]: () => [row('Исправный инструмент', 'В руке или в рюкзаке')],
    [ARTISAN_STARS.hand]: () => [row('Ударов на бревно', String(ARTISAN_LUMBER_RULES.handStrikes))],
    [ARTISAN_STARS.economy]: () =>
        reduction('Расход энергии удара при рубке', 1 - ARTISAN_LUMBER_RULES.energyMultiplier),
    [ARTISAN_STARS.oneStrike]: () => [
        row('Ударов на бревно', String(ARTISAN_LUMBER_RULES.masterStrikes)),
    ],
    [ARTISAN_STARS.endurance]: () => [
        row('Максимальный запас энергии', `+${ARTISAN_LUMBER_RULES.energyBonus} EN`),
    ],
    [ARTISAN_MINING_STARS.hand]: () => [
        row('Ударов киркой на камень', String(ARTISAN_MINING_RULES.handStrikes)),
    ],
    [ARTISAN_MINING_STARS.economy]: () =>
        reduction('Расход энергии удара киркой', 1 - ARTISAN_MINING_RULES.energyMultiplier),
    [ARTISAN_MINING_STARS.twoStrikes]: () => [
        row('Ударов киркой на камень', String(ARTISAN_MINING_RULES.masterStrikes)),
    ],
    [ARTISAN_MINING_STARS.endurance]: () => [
        row('Максимальный запас энергии', `+${ARTISAN_MINING_RULES.energyBonus} EN`),
    ],
    [ARTISAN_MINING_STARS.oreSight]: () => [row('Шанс найти железную руду', '+10 п. п.')],
    [FARMING_STARS.thriftySowing]: () => [
        row('Базовый расход энергии посева', `${FARMING_RULES.sowEnergy} EN`),
    ],
    [FARMING_STARS.measuredSowing]: () => [
        row('Длительность посева', `${FARMING_RULES.sowMs / 1000} с`),
    ],
    [FARMING_STARS.quickSprout]: () => [
        row('Время созревания', `${FARMING_RULES.growMs / 1000} с`),
    ],
    [FARMING_STARS.fullSheaf]: () => [
        row('Зерна за жатву при наличии места', String(FARMING_RULES.harvestGrain)),
    ],
    [COOKING_STARS.root]: () => [
        row(tGame('game.constellationFormula.bakingChance'), percent(COOKING_PRACTICED_CHANCE)),
    ],
    [COOKING_STARS.steadyHand]: () => [
        row(tGame('game.constellationFormula.bakingChance'), percent(COOKING_STEADY_CHANCE)),
    ],
    [COOKING_STARS.hotHearth]: () => [
        row(
            tGame('game.constellationFormula.bakingDuration'),
            String(COOKING_HOT_DURATION_MS / 1000)
        ),
    ],
    [COOKING_STARS.dryStore]: () => [
        row(tGame('game.constellationFormula.foodShelfLife'), `×${COOKING_DRY_STORE_MULTIPLIER}`),
    ],
    [COOKING_STARS.rusks]: recipeUnlock('rusks'),
    [COOKING_STARS.applePie]: recipeUnlock('apple_pie'),
    [COOKING_STARS.flatbread]: recipeUnlock('road_flatbread'),
    [COOKING_STARS.bitterBun]: recipeUnlock('bitter_bun'),
    [COOKING_STARS.charmBun]: recipeUnlock('charm_bun'),
    'blade.damage1': (b) => additive('Усиление урона мечом', b.swordDamageMultiplier - 1),
    'blade.damage2': (b) => additive('Усиление урона мечом', b.swordDamageMultiplier - 1),
    'blade.economy': (b) => reduction('Расход энергии удара мечом', 1 - b.swordEnergyMultiplier),
    'blade.tempo': (b) =>
        reduction('Интервал, подготовка и блокировка удара мечом', 1 - b.swordTempoMultiplier),
    'blade.critical': (b) => [
        row('Бонус крита удара мечом', `+${number(b.swordCritBonus * 100)} п.п.`),
    ],
    'blade.dodge': (b) => [
        row('Бонус уклонения с исправным мечом', `+${number(b.swordDodgeBonus * 100)} п.п.`),
    ],
    'blade.resolve': (b) =>
        reduction('Длительность нового оглушения', 1 - b.stunDurationMultiplier),
    'magic.spark_damage': (b) => additive('Усиление урона Искры', b.sparkDamageMultiplier - 1),
    'magic.spark_range': (b) => [row('Добавка к дальности Искры', `+${b.sparkRangeCells} клетка`)],
    'magic.spark_economy': (b) => [row('Расход маны Искры', `−${b.sparkManaDiscount} MP`)],
    'magic.barrier_strength': (b) => [
        row('Расход Барьера за единицу поглощённого урона', `${number(b.barrierManaPerDamage)} MP`),
    ],
    'magic.barrier_duration': (b) => [
        row('Добавка к длительности Барьера', `+${b.barrierDurationBonus} мс`),
    ],
    'magic.fire_damage': (b) => additive('Усиление урона взрывов', b.fireDamageMultiplier - 1),
    'magic.chains_duration': (b) => [
        row('Максимальная длительность Оков', `${number(b.chainsDurationMs / 1000)} с`),
    ],
    'magic.chains_party': () => [row('Живые участники отряда', 'Могут перемещаться')],
    ...Object.fromEntries(
        [1, 2, 3].flatMap((rank): Array<[string, Builder]> => [
            [
                `magic.spell_economy${rank}`,
                (b) => reduction('Расход маны заклинаний', 1 - b.spellManaMultiplier),
            ],
            [
                `magic.mana_rest${rank}`,
                (b) => additive('Восстановление маны в покое', b.manaRestMultiplier - 1),
            ],
        ])
    ),
    'arrow.damage1': (b) =>
        additive('Усиление урона Быстрого выстрела', b.shotDamageMultiplier - 1),
    'arrow.damage2': (b) =>
        additive('Усиление урона Быстрого выстрела', b.shotDamageMultiplier - 1),
    'arrow.range1': (b) => [
        row('Добавка к дальности Быстрого выстрела', `+${b.shotRangeCells} клетка`),
    ],
    'arrow.range2': (b) => [
        row('Добавка к дальности Быстрого выстрела', `+${b.shotRangeCells} клетка`),
    ],
    'arrow.economy': (b) => [
        row('Расход энергии Быстрого выстрела', `−${b.shotEnergyDiscount} EN`),
    ],
    'arrow.tempo': (b) => reduction('Интервал Быстрого выстрела', 1 - b.shotTempoMultiplier),
    'arrow.critical': (b) => [
        row('Бонус критического шанса Быстрого выстрела', `+${number(b.shotCritBonus * 100)} п.п.`),
    ],
    'life.move': (b) => additive('Усиление скорости движения', b.moveSpeedMultiplier - 1),
    'life.dash': (b) => reduction('Расход энергии рывка', 1 - b.dashEnergyMultiplier),
    'life.ration': (b) => [
        row(
            tGame('game.constellationFormula.foodHealingBonus'),
            `+${number(b.foodHealingBonus)} HP`
        ),
    ],
    'life.tread': (b) => reduction('Износ обуви при ходьбе', 1 - b.walkingBootWearMultiplier),
    'life.long_dash': (b) => [
        row('Длительность рывка', `${MOVEMENT_RULES.dashDurationMs + b.dashDurationBonus} мс`),
    ],
    'life.breath': (b) => [
        ...additive('Восстановление энергии при ходьбе', b.walkingEnergyRegenMultiplier - 1),
        ...additive('Восстановление энергии на месте', b.idleEnergyRegenMultiplier - 1),
    ],
    'life.endurance': (b) => additive('Максимальный запас энергии', b.energyCapacityMultiplier - 1),
    'life.rest': (b) =>
        additive('Дополнительное восстановление энергии на месте', b.restEnergyRegenBonus),
    'life.work': (b) => reduction('Расход энергии на полевые работы', 1 - b.workEnergyMultiplier),
    ...Object.fromEntries(
        ['shadow.speed', 'shadow.speed2', 'shadow.speed3'].map((id): [string, Builder] => [
            id,
            (b) => additive('Усиление скорости крадучись', b.sneakSpeedMultiplier - 1),
        ])
    ),
    ...Object.fromEntries(
        ['shadow.noise1', 'shadow.noise2', 'shadow.noise3'].map((id): [string, Builder] => [
            id,
            (b) => reduction('Шум движения крадучись', 1 - b.sneakNoiseMultiplier),
        ])
    ),
    ...Object.fromEntries(
        ['shadow.sight', 'shadow.sight2', 'shadow.sight3'].map((id): [string, Builder] => [
            id,
            (b) => reduction('Дистанция обнаружения крадущегося', 1 - b.sneakSightMultiplier),
        ])
    ),
    ...Object.fromEntries(
        [1, 2, 3].flatMap((rank): Array<[string, Builder]> => [
            [
                `theft.luck${rank}`,
                (b) => [
                    row(
                        'Бонус получения предмета при незамеченности',
                        `+${number(b.theftChanceBonus * 100)} п.п.`
                    ),
                ],
            ],
            [
                `theft.composure${rank}`,
                (b) => [
                    row(
                        'Риск поимки со спины',
                        `−${number(b.theftRearDetectionReduction * 100)} п.п.`
                    ),
                ],
            ],
        ])
    ),
    'theft.economy': (b) => [theftEnergy(b)],
    'theft.tempo': (b) => [theftTempo(b)],
    'theft.rhythm': (b) => [theftEnergy(b), theftTempo(b)],
    'magic.runic_echo': () => [
        row('Усиление следующего Быстрого выстрела', '+10%'),
        row('Время на Быстрый выстрел', '5000 мс'),
    ],
}
const knowledge: Record<string, Rows> = {
    'blade.insight1': attackKnowledge('обычного удара', false),
    'blade.insight2': attackKnowledge('обычного удара', true),
    'arrow.insight1': attackKnowledge('обоих выстрелов', false),
    'arrow.insight2': attackKnowledge('обоих выстрелов', true),
    'magic.insight': attackKnowledge('изученных заклинаний', true),
    ...resourceKnowledge('magic.mana', 'маны', [25, 10, null]),
    ...resourceKnowledge('life.energy', 'энергии', [25, 10, null]),
    ...healthKnowledge(),
}
const herbalismStarIds = new Set(herbalismStars.map(({ id }) => id))

/** Resolve one authored contribution, even when later or unrelated stars are selected. */
export function describePassiveConstellationBuild(
    node: Readonly<ConstellationStar>
): Pick<ConstellationBuildSummary, 'rows' | 'effects'> {
    if (node.effectType !== 'passive') throw new Error(`Not a passive star: ${node.id}`)
    if (
        ['undead', 'fat_zombie', 'slime'].includes(node.constellationId) ||
        herbalismStarIds.has(node.id)
    )
        return { rows: [], effects: [node.description] }
    if (['blade', 'arrow'].includes(node.constellationId) && node.results?.length)
        return {
            rows: node.results.map((value, index) => row(`Результат ${index + 1}`, value)),
            effects: [node.description],
        }
    if (node.kind === 'root' && node.id !== ARTISAN_STARS.root)
        return {
            rows: [row('Дополнительный численный эффект', 'Нет')],
            effects: [node.description],
        }
    const rows =
        knowledge[node.id] ??
        contributions[node.id]?.(resolveConstellationBonuses(new Set([node.id])))
    if (rows === undefined) throw new Error(`Missing passive result: ${node.id}`)
    return { rows: rows.map((entry) => ({ ...entry })), effects: [node.description] }
}
function attackKnowledge(target: string, exact: boolean): Rows {
    return [
        row(`Оценка урона ${target}`, exact ? 'точно' : 'шаг 2'),
        row(`Оценка интервала ${target}`, exact ? 'точно' : 'шаг 100 мс'),
        row(`Оценка крита ${target}`, exact ? 'точно' : 'шаг 2 п.п.'),
    ]
}
function resourceKnowledge(prefix: string, resource: string, steps: Array<number | null>) {
    return Object.fromEntries(
        steps.map((step, index) => [
            `${prefix}${index + 1}`,
            [
                row(
                    `Оценка текущей и максимальной ${resource}`,
                    step === null ? 'точно' : `шаг ${step}`
                ),
            ],
        ])
    )
}
function healthKnowledge() {
    return Object.fromEntries(
        [25, 10, 5, null].map((step, index) => [
            `life.hp${index + 1}`,
            [
                row(
                    'Оценка текущего и максимального здоровья',
                    step === null ? 'точно' : `шаг ${step}`
                ),
                row(
                    'Оценка скорости',
                    step === null ? 'точно' : `шаг ${number([0.5, 0.25, 0.125][index]!)} клетки/с`
                ),
                row(
                    'Оценка уклонения',
                    step === null ? 'точно' : `шаг ${number([2, 1, 0.5][index]!)} п.п.`
                ),
            ],
        ])
    )
}
