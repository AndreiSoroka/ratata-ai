import type { ItemDefinition, ItemId } from './inventory'
import { MAX_SATIETY } from './satiety.ts'

const minute = 60_000
export const COOKING_BASE_DURATION_MS = 50_000
export const COOKING_HOT_DURATION_MS = 40_000
export const COOKING_BASE_CHANCE = 0.5
export const COOKING_PRACTICED_CHANCE = 0.75
export const COOKING_STEADY_CHANCE = 0.9
export const COOKING_DRY_STORE_MULTIPLIER = 2

export const APPLE_ITEM = {
    id: 'food',
    name: 'Apple',
    maxStack: 5,
    healHp: 10,
    restoreSatiety: 15,
    shelfLifeMs: 2 * 60 * minute,
} as const satisfies ItemDefinition

export const BAKED_ITEM_IDS = [
    'bread',
    'rusks',
    'apple_pie',
    'bitter_bun',
    'charm_bun',
    'road_flatbread',
] as const
export type BakedItemId = (typeof BAKED_ITEM_IDS)[number]

export function isBakedItem(value: unknown): value is BakedItemId {
    return BAKED_ITEM_IDS.some((id) => id === value)
}

export const BAKED_ITEM_DEFINITIONS = {
    bread: {
        id: 'bread',
        name: 'Хлеб',
        description:
            'Восстанавливает 35 здоровья. Обычный срок хранения — 30 минут.',
        healHp: 35,
        restoreSatiety: MAX_SATIETY,
        shelfLifeMs: 30 * minute,
        maxStack: 1,
    },
    rusks: {
        id: 'rusks',
        name: 'Сухари',
        description:
            'Восстанавливают 20 здоровья. Обычный срок хранения — 5 часов.',
        healHp: 20,
        restoreSatiety: 50,
        shelfLifeMs: 300 * minute,
        maxStack: 1,
    },
    apple_pie: {
        id: 'apple_pie',
        name: 'Яблочный пирог',
        description:
            'Восстанавливает 50 здоровья. Обычный срок хранения — 45 минут.',
        healHp: 50,
        restoreSatiety: 65,
        shelfLifeMs: 45 * minute,
        maxStack: 1,
    },
    bitter_bun: {
        id: 'bitter_bun',
        name: 'Горькая булочка',
        description:
            'Восстанавливает 75 здоровья. Обычный срок хранения — 30 минут.',
        healHp: 75,
        restoreSatiety: 50,
        shelfLifeMs: 30 * minute,
        maxStack: 1,
    },
    charm_bun: {
        id: 'charm_bun',
        name: 'Чародейская булочка',
        description:
            'Восстанавливает 40 здоровья и 40 маны. Обычный срок хранения — 30 минут.',
        healHp: 40,
        restoreMana: 40,
        restoreSatiety: 50,
        shelfLifeMs: 30 * minute,
        maxStack: 1,
    },
    road_flatbread: {
        id: 'road_flatbread',
        name: 'Дорожная лепёшка',
        description:
            'Восстанавливает 40 энергии. Обычный срок хранения — 2 часа.',
        restoreEnergy: 40,
        restoreSatiety: 60,
        shelfLifeMs: 120 * minute,
        maxStack: 1,
    },
    spoiled_food: {
        id: 'spoiled_food',
        name: 'Испорченная еда',
        description: 'Эту еду уже нельзя съесть.',
        // A whole stack can spoil even when no other slot is free.
        maxStack: APPLE_ITEM.maxStack,
    },
} as const satisfies Record<BakedItemId | 'spoiled_food', ItemDefinition>

export const COOKING_STARS = {
    root: 'artisan.cooking',
    steadyHand: 'artisan.cooking_steady_hand',
    hotHearth: 'artisan.cooking_hot_hearth',
    dryStore: 'artisan.cooking_dry_store',
    rusks: 'artisan.cooking_rusks',
    applePie: 'artisan.cooking_apple_pie',
    flatbread: 'artisan.cooking_flatbread',
    bitterBun: 'artisan.cooking_bitter_bun',
    charmBun: 'artisan.cooking_charm_bun',
} as const

export const HERBALIST_STAR = 'artisan.herbalist'
export const HEALING_PAIR_STAR = 'artisan.herbalist_healing_pair'

export const COOKING_STAR_TEXT = {
    [COOKING_STARS.root]: ['Готовка', 'Cooking'],
    [COOKING_STARS.steadyHand]: ['Верная рука', 'Steady Hand'],
    [COOKING_STARS.hotHearth]: ['Жаркий под', 'Hot Hearth'],
    [COOKING_STARS.dryStore]: ['Сухой короб', 'Dry Storage'],
    [COOKING_STARS.rusks]: ['Сушка сухарей', 'Drying Rusks'],
    [COOKING_STARS.applePie]: ['Яблочный пирог', 'Apple Pie'],
    [COOKING_STARS.flatbread]: ['Дорожная лепёшка', 'Road Flatbread'],
    [COOKING_STARS.bitterBun]: ['Горькая сдоба', 'Bitter Pastry'],
    [COOKING_STARS.charmBun]: ['Чародейская сдоба', 'Enchanted Pastry'],
    [HERBALIST_STAR]: ['Травник', 'Herbalist'],
    [HEALING_PAIR_STAR]: ['Лечебная пара', 'Medicinal Pair'],
} as const

export type CookingRecipeId = BakedItemId
export const COOKING_RECIPE_IDS = BAKED_ITEM_IDS

export type CookingIngredients = Partial<Record<ItemId, number>>
export type CookingStarId = (typeof COOKING_STARS)[keyof typeof COOKING_STARS]
export type CookingRequirement = keyof typeof COOKING_STAR_TEXT

export interface CookingRecipe {
    id: CookingRecipeId
    output: BakedItemId
    ingredients: CookingIngredients
    requiredStars: readonly CookingRequirement[]
}

export const COOKING_RECIPES: Readonly<Record<CookingRecipeId, CookingRecipe>> =
    {
        bread: {
            id: 'bread',
            output: 'bread',
            ingredients: { grain: 3 },
            requiredStars: [],
        },
        rusks: {
            id: 'rusks',
            output: 'rusks',
            ingredients: { bread: 1 },
            requiredStars: [COOKING_STARS.rusks],
        },
        apple_pie: {
            id: 'apple_pie',
            output: 'apple_pie',
            ingredients: { grain: 2, food: 2 },
            requiredStars: [COOKING_STARS.applePie],
        },
        bitter_bun: {
            id: 'bitter_bun',
            output: 'bitter_bun',
            ingredients: { grain: 3, herbs: 2 },
            requiredStars: [COOKING_STARS.bitterBun, HEALING_PAIR_STAR],
        },
        charm_bun: {
            id: 'charm_bun',
            output: 'charm_bun',
            ingredients: { grain: 3, magical_herb: 2 },
            requiredStars: [COOKING_STARS.charmBun, HERBALIST_STAR],
        },
        road_flatbread: {
            id: 'road_flatbread',
            output: 'road_flatbread',
            ingredients: { grain: 2, common_herb: 3 },
            requiredStars: [COOKING_STARS.flatbread],
        },
    }

export function isCookingRecipeId(value: unknown): value is CookingRecipeId {
    return COOKING_RECIPE_IDS.some((id) => id === value)
}

export type EdibleItemId = 'food' | BakedItemId

export function isEdibleItem(value: unknown): value is EdibleItemId {
    return value === 'food' || isBakedItem(value)
}
