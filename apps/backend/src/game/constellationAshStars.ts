import {
    type AbilityId,
    ASH_SKELETON_HEAL_TIERS,
    type AshSkeletonHealTier,
} from '@my-game-ratata/contracts'

import { type ConstellationStar, star } from './constellationDefinition'
import type { SkyPoint } from './constellationGeometry'

type AshStar = readonly [
    id: string,
    name: string,
    description: string,
    parent: string,
    minimumLevel: number,
    x: number,
    y: number,
    ability?: AbilityId,
]

function hpExchange(ratio: number): readonly [number, number] {
    return ratio < 1 ? [1 / ratio, 1] : [1, ratio]
}

export function ashSkeletonHealingText(
    tier: AshSkeletonHealTier
): readonly [string, string] {
    const { ratio, successChance, bonusRatio, bonusChance } =
        ASH_SKELETON_HEAL_TIERS[tier]
    const [cost, healing] = hpExchange(ratio)
    if (bonusChance === 0) {
        return [
            `Лечение другого скелета срабатывает с вероятностью ${String(successChance * 100)}%. За ${String(cost)} своих HP вы восстанавливаете скелету ${String(healing)} HP.`,
            `Healing another skeleton succeeds ${String(successChance * 100)}% of the time. Spending ${String(cost)} of your HP restores ${String(healing)} HP to the skeleton.`,
        ]
    }
    const [bonusCost, bonusHealing] = hpExchange(bonusRatio)
    return [
        `Лечение другого скелета срабатывает всегда. С вероятностью ${String(bonusChance * 100)}% вы восстанавливаете ${String(bonusHealing)} HP за ${String(bonusCost)} своих HP, иначе ${String(healing)} HP за ${String(cost)} своих HP.`,
        `Healing another skeleton always succeeds. There is a ${String(bonusChance * 100)}% chance to restore ${String(bonusHealing)} HP for ${String(bonusCost)} of your HP. Otherwise, you restore ${String(healing)} HP for ${String(cost)} of your HP.`,
    ]
}

/** Four planar branches. Event stars follow mastery and their parent directly. */
// prettier-ignore
const authored: readonly AshStar[] = [
    ['heal_power1', 'Костяной шов', 'Обычное лечение сильнее на 15%.', 'root', 1, -300, 0],
    ['heal_power2', 'Костяная вязь', 'Обычное лечение сильнее ещё на 15%.', 'heal_power1', 4, -500, 0],
    ['heal_power3', 'Целый остов', 'Обычное лечение сильнее ещё на 15%.', 'heal_power2', 8, -720, 0],
    ['heal_chance1', 'Ответ из праха', 'Шанс обычного исцеления выше на 3 п.п.', 'heal_power1', 2, -480, -190],
    ['heal_chance2', 'Голос из праха', 'Шанс обычного исцеления выше ещё на 3 п.п.', 'heal_chance1', 6, -700, -240],
    ['heal_radius1', 'Шёпот через стену', 'Радиус исцеления больше на одну клетку. Преграды по-прежнему заслоняют цель.', 'heal_power1', 3, -480, 190],
    ['heal_radius2', 'Дальний зов', 'Радиус исцеления больше ещё на одну клетку.', 'heal_radius1', 7, -720, 190],
    ['heal_walk', 'Неслышная поступь', 'Молитву целения можно читать обычным шагом.', 'heal_radius1', 8, -700, 375],
    ['heal_second', 'Два имени', 'При достатке маны лечение распространяется на второго раненого союзника за 5 маны.', 'heal_radius2', 12, -970, 190],
    ['astral_satiety', 'Астральное насыщение', 'Сытость сохраняется, пока в пределах пяти клеток есть действующий скелет.', 'root', 5, 170, -145],
    ['revive_chance1', 'Уловить эхо', 'Шанс возвращения выше на 5 п.п., до 95%.', 'revive', 6, -235, -520],
    ['revive_chance2', 'Удержать эхо', 'Шанс возвращения выше ещё на 5 п.п., до 95%.', 'revive_chance1', 9, -465, -620],
    ['revive_chance3', 'Призвать по имени', 'Шанс возвращения выше ещё на 5 п.п., до 95%.', 'revive_chance2', 12, -690, -800],
    ['revive_hp1', 'Крепкая нить', 'Возвращение восстанавливает ещё 10 п.п. максимума HP.', 'revive', 6, 0, -525],
    ['revive_hp2', 'Сплетение', 'Возвращение восстанавливает ещё 10 п.п. максимума HP.', 'revive_hp1', 9, 0, -750],
    ['revive_hp3', 'Цельная нить', 'Возвращение восстанавливает ещё 10 п.п. максимума HP.', 'revive_hp2', 12, 0, -980],
    ['revive_focus1', 'Один вдох', 'Возвращение длится на 150 мс меньше.', 'revive', 7, 230, -525],
    ['revive_focus2', 'Короткое слово', 'Возвращение длится ещё на 150 мс меньше.', 'revive_focus1', 11, 350, -740],
    ['revive_radius', 'Рука издалека', 'Радиус возвращения больше на одну клетку.', 'revive', 8, 365, -335],
    ['raise', 'Подъём скелета', 'Поднимает временного союзного скелета из подходящих останков.', 'root', 2, 330, 0, 'ash_raise'],
    ['orders', 'Слово дозорного', 'Позволяет отдавать приказы трём союзным скелетам.', 'raise', 3, 550, -150, 'ash_order'],
    ['tame', 'Приручение скелетов', 'Привязывает свободного скелета. Можно держать до трёх постоянных прислужников.', 'orders', 4, 770, -310, 'ash_tame'],
    ['donate', 'Дар праха', 'Передаёт скелету 70 опыта из текущей полосы Праха и увеличивает его базовое здоровье на 10%.', 'orders', 6, 770, -150, 'ash_gift'],
    ['sacrifice', 'Жертва праха', 'Передаёт скелету 200 опыта из полного запаса Праха и увеличивает его базовое здоровье на 20%.', 'donate', 10, 990, -150, 'ash_sacrifice'],
    ['raise_slot1', 'Двойной дозор', 'Одновременно можно поднять двоих прислужников.', 'raise', 6, 530, 60],
    ['raise_slot2', 'Тройной дозор', 'Одновременно можно поднять троих прислужников.', 'raise_slot1', 12, 755, 60],
    ['raise_time1', 'Долгая смена', 'Прислужник держится на 15 секунд дольше.', 'raise', 3, 565, 310],
    ['raise_time2', 'До сумерек', 'Прислужник держится ещё на 15 секунд дольше.', 'raise_time1', 6, 765, 310],
    ['raise_time3', 'До звёзд', 'Прислужник держится ещё на 15 секунд дольше.', 'raise_time2', 10, 975, 325],
    ['raise_hp1', 'Костяной остов', 'Новый прислужник появляется с дополнительными 10 п.п. максимума HP.', 'raise_slot1', 7, 730, 170],
    ['raise_hp2', 'Крепкий остов', 'Новый прислужник появляется ещё с 10 п.п. максимума HP.', 'raise_hp1', 11, 960, 170],
    ['raise_focus', 'Быстрый сбор', 'Обряд подъёма длится на 300 мс меньше.', 'raise', 7, 300, 325],
    ['brand', 'Пепельная печать', 'Обращает молитву против одной видимой враждебной цели.', 'root', 0, 0, 260],
    ['exhaustion1', 'Тленный сгусток I', 'Сгусток истощает здоровье, ману и энергию. Если Прах отвечает, их максимумы снижаются на 20% на 30 минут.', 'brand', 3, 130, 810, 'ash_exhaustion'],
    ['exhaustion2', 'Тленный сгусток II', 'Проклятие снижает максимумы здоровья, маны и энергии на 30%.', 'exhaustion1', 5, 370, 935],
    ['exhaustion3', 'Тленный сгусток III', 'Проклятие снижает максимумы здоровья, маны и энергии на 70%.', 'exhaustion2', 9, 620, 1050],
    ['omen1', 'След на золе', 'Показывает подсказку о настроении Хранителя Праха.', 'brand', 2, -110, 485],
    ['omen2', 'Читаемые знаки', 'Показывает настроение Хранителя Праха.', 'omen1', 4, -120, 690],
    ['omen3', 'Воля Хранителя', 'Показывает текущий шанс ответа Хранителя Праха на исцеление.', 'omen2', 7, -175, 890],
    ['omen4', 'Час перемены', 'Показывает время до следующей смены настроения.', 'omen3', 10, -220, 1090],
    ['dash', 'Пепельный шаг', 'После полезного лечения следующий рывок в течение 8 секунд стоит на 5 энергии меньше.', 'brand', 5, -320, 410],
    ['mana', 'Плата за милость', 'Полезное лечение другого союзника возвращает 2 маны раз в 15 секунд.', 'dash', 8, -530, 460],
    ['heart', 'Сердце лича', 'Связывает сердце с сундуком для возвращения через десять минут с 70% опыта.', 'brand', 9, 205, 530, 'ash_heart'],
    ['skeleton_heal1', 'Костяной обмен I', ashSkeletonHealingText(1)[0], 'heal_power1', 2, -475, -95],
    ['skeleton_heal2', 'Костяной обмен II', ashSkeletonHealingText(2)[0], 'skeleton_heal1', 4, -715, -95],
    ['skeleton_heal3', 'Костяной обмен III', ashSkeletonHealingText(3)[0], 'skeleton_heal2', 5, -955, -95],
]

export const ashStars: ConstellationStar[] = authored.map(
    ([id, name, description, parent, minimumLevel, , , ability]) => ({
        ...star(
            'prayer_grave',
            id,
            name,
            description,
            [parent],
            [],
            'pray_grave'
        ),
        minimumLevel,
        results: [description],
        ...(id === 'brand' || id === 'exhaustion2' || id === 'exhaustion3'
            ? { acquisition: 'event' as const }
            : {}),
        ...(ability === undefined
            ? {}
            : {
                  acquisition: 'event' as const,
                  kind: 'ability' as const,
                  effectType: 'active' as const,
                  activationAbilityId: ability,
              }),
    })
)

export const ashTemplatePositions: Record<string, SkyPoint> = {
    'prayer_grave.root': { x: 0, y: 0 },
    'prayer_grave.revive': { x: 0, y: -300 },
    ...Object.fromEntries(
        authored.map(([id, , , , , x, y]) => [`prayer_grave.${id}`, { x, y }])
    ),
}
