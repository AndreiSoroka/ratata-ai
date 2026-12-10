import { CARTOGRAPHY_SUPPLY_IDS } from './cartography'
import { CARTOGRAPHY_ITEMS } from './cartographyItems'
import { CLOTHING_ITEMS, clothingItemIds } from './clothing'
import { BAKED_ITEM_DEFINITIONS, BAKED_ITEM_IDS } from './cooking'
import type { CharacterArchetype } from './creatures'
import { HERB_ITEM_DEFINITIONS } from './herbs'
import type { ItemInstanceSnapshot } from './index'
import { PLOT_ITEM_IDS, PLOT_ITEMS } from './plotItems'
import { PORTABLE_LIGHT_ITEMS } from './portableLights'
import { TROPHY_ITEM_DEFINITIONS } from './questTrophies'

export { CLOTHING_ITEMS, clothingItemIds } from './clothing'

export const INVENTORY_CAPACITY = 50

export const itemIds = [
    ...clothingItemIds,
    'food',
    'old_sword',
    'simple_sword',
    'slime_heart',
    'lich_heart',
    'bone',
    'herbs',
    'poisonous_herb',
    'common_herb',
    'magical_herb',
    'fiber',
    'scrap',
    'iron_ore',
    'wood',
    'grain',
    'wheat_seed',
    'axe',
    'stone_axe',
    'pickaxe',
    'stone',
    'sapling',
    'brushwood',
    'torch',
    'lantern',
    'zombie_heart',
    ...BAKED_ITEM_IDS,
    'spoiled_food',
    ...CARTOGRAPHY_SUPPLY_IDS,
    'cartographic_map',
    ...PLOT_ITEM_IDS,
] as const

export type ItemId = (typeof itemIds)[number] | 'unknown_herb'

const concreteItemIds = new Set<string>(itemIds)

export function isConcreteItemId(
    value: unknown
): value is (typeof itemIds)[number] {
    return typeof value === 'string' && concreteItemIds.has(value)
}

export const equipmentSlotIds = ['weapon', 'boots', 'light', 'body'] as const
export type EquipmentSlotId = (typeof equipmentSlotIds)[number]

export const characterEquipmentSlots: Record<
    CharacterArchetype,
    readonly EquipmentSlotId[]
> = {
    human: equipmentSlotIds,
    skeleton: equipmentSlotIds,
    fat_zombie: equipmentSlotIds,
    slime: [],
}

export type InventoryActionKind = 'discard' | 'drop' | 'eat' | 'equip' | 'stash'

export type EquipmentActionKind = 'unequip'

export interface ItemWeaponStats {
    maxDamage: number
    minDamage: number
}

export interface ItemStatBonuses {
    armor?: number
    dodgeChance?: number
    footstepRadiusMultiplier?: number
    moveSpeedMultiplier?: number
}

interface GatheringCapability {
    energy: number
    durationMs: number
    wear: number
}

export interface ItemDefinition {
    maxStack?: number
    description?: string
    equipmentSlots?: readonly EquipmentSlotId[]
    healHp?: number
    restoreMana?: number
    restoreEnergy?: number
    restoreSatiety?: number
    shelfLifeMs?: number
    id: ItemId
    name: string
    price?: number
    maxDurability?: number
    gathering?: {
        tree?: GatheringCapability & { removalEnergy?: number }
        stone?: GatheringCapability
        bush?: GatheringCapability
    }
    fullRepairPrice?: number
    durabilityWear?: {
        attack?: number
        walkPixels?: number
        hit?: number
    }
    statBonuses?: ItemStatBonuses
    weapon?: ItemWeaponStats
}

export const ITEM_DEFINITIONS: Record<ItemId, ItemDefinition> = {
    ...CLOTHING_ITEMS,
    ...BAKED_ITEM_DEFINITIONS,
    ...HERB_ITEM_DEFINITIONS,
    ...PORTABLE_LIGHT_ITEMS,
    ...TROPHY_ITEM_DEFINITIONS,
    ...CARTOGRAPHY_ITEMS,
    ...PLOT_ITEMS,
    lich_heart: {
        id: 'lich_heart',
        name: 'Сердце лича',
        maxStack: 1,
        description:
            'Сердце в пепельной печати. Связь держится, пока оно лежит в своём сундуке.',
    },
    axe: {
        id: 'axe',
        name: 'Топор',
        description:
            'Рубит деревья с минимальным износом. Можно использовать в бою.',
        equipmentSlots: ['weapon'],
        price: 25,
        maxDurability: 1000,
        gathering: {
            tree: { energy: 15, removalEnergy: 5, durationMs: 2000, wear: 1 },
            bush: { energy: 1, durationMs: 400, wear: 1 },
        },
        fullRepairPrice: 10,
        durabilityWear: { attack: 5 },
        weapon: { minDamage: 4, maxDamage: 7 },
    },
    stone_axe: {
        id: 'stone_axe',
        name: 'Каменный топор',
        description:
            'Дешёвый топор: рубит дерево, но служит заметно меньше железного.',
        equipmentSlots: ['weapon'],
        price: 10,
        maxDurability: 100,
        fullRepairPrice: 4,
        durabilityWear: { attack: 5 },
        gathering: {
            tree: { energy: 15, removalEnergy: 5, durationMs: 2000, wear: 1 },
            bush: { energy: 1, durationMs: 400, wear: 1 },
        },
        weapon: { minDamage: 2, maxDamage: 4 },
    },
    pickaxe: {
        id: 'pickaxe',
        name: 'Кирка',
        description: 'Прочный инструмент для добычи камня и железной руды.',
        equipmentSlots: ['weapon'],
        price: 25,
        maxDurability: 1000,
        gathering: { stone: { energy: 15, durationMs: 2000, wear: 1 } },
        fullRepairPrice: 10,
        durabilityWear: { attack: 5 },
        weapon: { minDamage: 3, maxDamage: 6 },
    },
    stone: {
        id: 'stone',
        name: 'Камень',
        maxStack: 1,
        description: 'Добытый камень. Занимает отдельную ячейку.',
    },
    brushwood: {
        id: 'brushwood',
        name: 'Хворост',
        maxStack: 9,
        price: 1,
        description:
            'Сухие ветки для растопки и городского отопления. До 9 единиц в ячейке.',
    },
    sapling: {
        id: 'sapling',
        name: 'Саженец',
        maxStack: 15,
        price: 3,
        description:
            'Посади на свободной земле, чтобы за 10 минут вырастить взрослое лесное дерево. Пень сначала нужно убрать. До 15 саженцев в ячейке.',
    },
    grain: {
        id: 'grain',
        name: 'Зерно',
        maxStack: 9,
        description: 'Собранная пшеница для хлеба. До 9 единиц в ячейке.',
    },
    wheat_seed: {
        id: 'wheat_seed',
        name: 'Семена пшеницы',
        maxStack: 15,
        description:
            'Одно семя нужно для посева грядки пшеницы. Иногда встречаются в сундуках и выпадают с урожаем. До 15 семян в ячейке.',
    },
    fiber: {
        id: 'fiber',
        name: 'Волокно',
        maxStack: 1,
        description: 'Прочное растительное волокно для ремесла.',
    },
    scrap: {
        id: 'scrap',
        name: 'Железо',
        description:
            'Выплавленный металл для изготовления оружия и инструментов.',
    },
    iron_ore: {
        id: 'iron_ore',
        name: 'Железная руда',
        description: 'Руда для выплавки железа в печи.',
    },
    wood: {
        id: 'wood',
        name: 'Древесина',
        maxStack: 1,
        description: 'Заготовка для ремесла. Занимает отдельную ячейку.',
    },
    food: {
        healHp: 10,
        id: 'food',
        name: 'Apple',
        restoreSatiety: 15,
        shelfLifeMs: 2 * 60 * 60_000,
    },
    old_sword: {
        gathering: {
            tree: { energy: 20, removalEnergy: 10, durationMs: 4000, wear: 20 },
            bush: { energy: 2, durationMs: 600, wear: 1 },
        },
        equipmentSlots: ['weapon'],
        id: 'old_sword',
        name: 'Old Sword',
        price: 12,
        maxDurability: 200,
        fullRepairPrice: 5,
        durabilityWear: { attack: 1 },
        weapon: {
            maxDamage: 6,
            minDamage: 3,
        },
    },
    simple_sword: {
        gathering: {
            tree: { energy: 20, removalEnergy: 10, durationMs: 4000, wear: 20 },
            bush: { energy: 2, durationMs: 600, wear: 1 },
        },
        equipmentSlots: ['weapon'],
        id: 'simple_sword',
        name: 'Simple Sword',
        price: 25,
        maxDurability: 200,
        fullRepairPrice: 10,
        durabilityWear: { attack: 1 },
        weapon: {
            maxDamage: 11,
            minDamage: 7,
        },
    },
}

export type ItemCondition = Pick<ItemInstanceSnapshot, 'itemId' | 'durability'>

/** Legacy instances without condition start intact; non-equipment has no condition. */
export function itemDurability(item: ItemCondition): number | undefined {
    const maximum = ITEM_DEFINITIONS[item.itemId].maxDurability
    return maximum === undefined ? undefined : (item.durability ?? maximum)
}

export function isItemBroken(item: ItemCondition): boolean {
    return itemDurability(item) === 0
}

export function itemStatBonuses(item?: ItemCondition) {
    return item === undefined || isItemBroken(item)
        ? undefined
        : ITEM_DEFINITIONS[item.itemId].statBonuses
}

/** Full restoration quote; payment and service access remain server-authoritative. */
export function itemRepairPrice(item: ItemCondition): number {
    const definition = ITEM_DEFINITIONS[item.itemId]
    const current = itemDurability(item)
    if (
        current === undefined ||
        definition.maxDurability === undefined ||
        definition.fullRepairPrice === undefined ||
        current >= definition.maxDurability
    ) {
        return 0
    }
    return Math.max(
        1,
        Math.ceil(
            (definition.fullRepairPrice *
                (definition.maxDurability - current)) /
                definition.maxDurability
        )
    )
}

export { type EdibleItemId, isEdibleItem } from './cooking'
