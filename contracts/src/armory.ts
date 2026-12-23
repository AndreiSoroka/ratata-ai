import type { ArrowItemId, extraGearIds } from './armoryIds'
import type { ItemDefinition } from './inventory'
import type { DeityId } from './progression'
export * from './armoryIds'
type GearId = (typeof extraGearIds)[number]
function gear(
    id: GearId,
    name: string,
    description: string,
    price: number,
    maxDurability: number,
    hands: 1 | 2,
    properties: Partial<ItemDefinition>
): ItemDefinition {
    return {
        id,
        name,
        description,
        price,
        maxDurability,
        fullRepairPrice: Math.ceil(price * 0.4),
        equipmentSlots: ['weapon'],
        hands,
        ...properties,
    }
}
function sword(
    id: GearId,
    name: string,
    description: string,
    price: number,
    maxDurability: number,
    hands: 1 | 2,
    weapon: NonNullable<ItemDefinition['weapon']>
) {
    return gear(id, name, description, price, maxDurability, hands, {
        weapon,
        durabilityWear: { attack: 1 },
        blade: true,
    })
}
function bow(
    id: GearId,
    name: string,
    description: string,
    price: number,
    maxDurability: number,
    modifiers: NonNullable<ItemDefinition['bow']>
) {
    return gear(id, name, description, price, maxDurability, 2, {
        bow: modifiers,
    })
}
function focus(
    id: GearId,
    name: string,
    price: number,
    maxDurability: number,
    hands: 1 | 2,
    percent: number,
    fireOnly = false
) {
    return gear(
        id,
        name,
        '+' +
            String(percent) +
            (fireOnly
                ? '% к урону огненных заклинаний.'
                : '% к урону боевых заклинаний.'),
        price,
        maxDurability,
        hands,
        { magic: { multiplier: 1 + percent / 100, fireOnly } }
    )
}
function shield(
    id: GearId,
    name: string,
    price: number,
    maxDurability: number,
    armor: number
) {
    return gear(
        id,
        name,
        '+' + String(armor) + ' брони против физического урона.',
        price,
        maxDurability,
        1,
        { equipmentSlots: ['offhand'], statBonuses: { armor } }
    )
}
function amulet(id: GearId, name: string, deityId: DeityId, deity: string) {
    const blessed = id.startsWith('blessed_')
    const bonus = blessed ? 10 : 5
    return gear(
        id,
        blessed ? 'Освящённый амулет «' + name + '»' : name,
        '+' + String(bonus) + ' п. п. к шансу ответа ' + deity + '.',
        blessed ? 60 : 25,
        blessed ? 250 : 150,
        1,
        {
            equipmentSlots: ['weapon', 'offhand'],
            amulet: { deityId, chanceBonus: bonus / 100 },
        }
    )
}

export const ARMORY_ITEMS: Record<GearId | ArrowItemId, ItemDefinition> = {
    short_sword: sword(
        'short_sword',
        'Короткий меч',
        'Быстрые удары одной рукой.',
        22,
        160,
        1,
        { minDamage: 5, maxDamage: 8, cycleMs: 350 }
    ),
    long_sword: sword(
        'long_sword',
        'Длинный меч',
        'Медленный удар по одной цели. Дальность и ширина удара больше на 50%.',
        40,
        250,
        2,
        { minDamage: 9, maxDamage: 14, cycleMs: 650, reachMultiplier: 1.5 }
    ),
    dueling_sword: sword(
        'dueling_sword',
        'Дуэльный меч',
        '+10 п. п. к шансу критического удара.',
        45,
        180,
        1,
        { minDamage: 6, maxDamage: 10, cycleMs: 400, critBonus: 0.1 }
    ),
    heavy_sword: sword(
        'heavy_sword',
        'Тяжёлый меч',
        '+5 п. п. к шансу оглушения.',
        55,
        350,
        2,
        { minDamage: 13, maxDamage: 19, cycleMs: 850, stunBonus: 0.05 }
    ),
    slingshot: bow(
        'slingshot',
        'Рогатка',
        'Быстрый выстрел камешком без расхода стрел.',
        4,
        40,
        { slingshot: true, rangeCells: -1 }
    ),
    old_bow: bow(
        'old_bow',
        'Старый лук',
        'Подходит для обоих выстрелов, быстро изнашивается.',
        12,
        40,
        {}
    ),
    simple_bow: bow(
        'simple_bow',
        'Простой лук',
        '+10% к урону стрел.',
        25,
        200,
        { damageMultiplier: 1.1 }
    ),
    short_bow: bow(
        'short_bow',
        'Короткий лук',
        'Откат короче на 20%, дальность меньше на одну клетку.',
        28,
        160,
        { cooldownMultiplier: 0.8, rangeCells: -1 }
    ),
    long_bow: bow(
        'long_bow',
        'Длинный лук',
        '+2 клетки дальности, +20% к урону, откат длиннее на 25%.',
        45,
        250,
        { rangeCells: 2, damageMultiplier: 1.2, cooldownMultiplier: 1.25 }
    ),
    hunting_bow: bow(
        'hunting_bow',
        'Охотничий лук',
        '+10 п. п. к шансу критического попадания стрелой.',
        40,
        220,
        { critBonus: 0.1 }
    ),
    old_wand: focus('old_wand', 'Старый жезл', 12, 40, 1, 5),
    simple_wand: focus('simple_wand', 'Простой жезл', 25, 200, 1, 10),
    fire_wand: focus('fire_wand', 'Жезл пламени', 35, 180, 1, 20, true),
    oak_staff: focus('oak_staff', 'Дубовый посох', 45, 250, 2, 25),
    archmage_staff: focus('archmage_staff', 'Посох архимага', 70, 300, 2, 35),
    wooden_shield: shield('wooden_shield', 'Деревянный щит', 12, 100, 1),
    reinforced_shield: shield(
        'reinforced_shield',
        'Укреплённый щит',
        24,
        200,
        2
    ),
    iron_shield: shield('iron_shield', 'Железный щит', 36, 350, 3),
    hearth_amulet: amulet(
        'hearth_amulet',
        'Уголёк Матери',
        'hearth',
        'Угольной Матери'
    ),
    road_amulet: amulet(
        'road_amulet',
        'Дорожный узел',
        'road',
        'Безымянного Путника'
    ),
    lantern_amulet: amulet(
        'lantern_amulet',
        'Око Архивариуса',
        'lantern',
        'Слепого Архивариуса'
    ),
    grave_amulet: amulet(
        'grave_amulet',
        'Печать Праха',
        'grave',
        'Хранителя Праха'
    ),
    blessed_hearth_amulet: amulet(
        'blessed_hearth_amulet',
        'Уголёк Матери',
        'hearth',
        'Угольной Матери'
    ),
    blessed_road_amulet: amulet(
        'blessed_road_amulet',
        'Дорожный узел',
        'road',
        'Безымянного Путника'
    ),
    blessed_lantern_amulet: amulet(
        'blessed_lantern_amulet',
        'Око Архивариуса',
        'lantern',
        'Слепого Архивариуса'
    ),
    blessed_grave_amulet: amulet(
        'blessed_grave_amulet',
        'Печать Праха',
        'grave',
        'Хранителя Праха'
    ),
    wooden_arrow: {
        id: 'wooden_arrow',
        name: 'Деревянная стрела',
        description: 'Обычная стрела для лука.',
        maxStack: 50,
        price: 5,
        arrowDamage: 0,
    },
    iron_arrow: {
        id: 'iron_arrow',
        name: 'Стрела с железным наконечником',
        description: '+2 к базовому урону выстрела.',
        maxStack: 50,
        price: 10,
        arrowDamage: 2,
    },
}
