import {
    ABILITY_DEFINITIONS,
    type AbilityId,
    type ConstellationId,
    type DeityId,
    HERO_BACKGROUND_DEFINITIONS,
    type HeroClass,
    ITEM_DEFINITIONS,
    type ItemId,
    MASTERY_NAMES,
} from '@my-game-ratata/contracts'

import { armoryDescriptions } from './armoryDescriptions'

export const backgroundMessages = {
    vanguard: [HERO_BACKGROUND_DEFINITIONS.vanguard.name, 'Vanguard'],
    ranger: [HERO_BACKGROUND_DEFINITIONS.ranger.name, 'Ranger'],
    arcanist: [HERO_BACKGROUND_DEFINITIONS.arcanist.name, 'Arcanist'],
    cleric: [HERO_BACKGROUND_DEFINITIONS.cleric.name, 'Cleric'],
} as const satisfies Record<HeroClass, readonly [string, string]>

export const backgroundDescriptions = {
    vanguard: [
        HERO_BACKGROUND_DEFINITIONS.vanguard.description,
        'Years on the front line built a strong body and taught you the basics of the Blade.',
    ],
    ranger: [
        HERO_BACKGROUND_DEFINITIONS.ranger.description,
        'Life on the road built your stamina and taught you the basics of the Arrow.',
    ],
    arcanist: [
        HERO_BACKGROUND_DEFINITIONS.arcanist.description,
        'Studying spells expanded your mana reserve and taught you the basics of Magic.',
    ],
    cleric: [
        HERO_BACKGROUND_DEFINITIONS.cleric.description,
        'A life of service taught you to pray and bring fallen companions back.',
    ],
} as const satisfies Record<HeroClass, readonly [string, string]>

function withAuthoredRussian<Key extends string>(
    english: Record<Key, string>,
    source: (id: Key) => string
) {
    return Object.fromEntries(
        (Object.keys(english) as Key[]).map((id) => [id, [source(id), english[id]] as const])
    ) as Record<Key, readonly [string, string]>
}

export const abilityMessages = withAuthoredRussian(
    {
        wide_swing: 'Wide swing',
        circular_swing: 'Circular swing',
        lunge: 'Lunge',
        pommel_strike: 'Pommel strike',
        defensive_stance: 'Defensive stance',
        pray: 'Prayer',
        pray_woven: 'Woven prayer',
        pray_road: 'Wanderer’s prayer',
        pray_lantern: 'Prayer of clarity',
        pray_grave: 'Prayer of ashes',
        ash_raise: 'Raise skeleton',
        ash_order: 'Command skeleton',
        ash_tame: 'Tame skeletons',
        ash_exhaustion: 'Withering bolt',
        ash_gift: 'Gift of ash',
        ash_sacrifice: 'Ash sacrifice',
        ash_heart: 'Lich’s heart',
        spark: 'Spark',
        barrier: 'Barrier',
        shot: 'Quick shot',
        sniper_shot: 'Sniper shot',
        skeleton_strike: 'Bone strike',
        fireball: 'Firebolt',
        greater_fireball: 'Greater fireball',
        chains: 'Chains',
        blink: 'Blink',
        dispel_magic: 'Dispel magic',
        city_portal: 'Portal',
    } satisfies Record<AbilityId, string>,
    (id) => ABILITY_DEFINITIONS[id].name
)

export const masteryMessages = withAuthoredRussian(
    {
        blade: 'Blade',
        magic: 'Magic',
        prayer: 'Coal Mother',
        arrow: 'Arrow',
        life: 'Life',
        shadow: 'Stealth',
        theft: 'Thievery',
        prayer_road: 'Wanderer’s Path',
        prayer_lantern: 'Clarity',
        prayer_grave: 'Ash',
        undead: 'Undead',
        fat_zombie: 'Heavy Flesh',
        artisan: 'Artisan',
        cartography: 'Cartographer',
        slime: 'Slime',
    } satisfies Record<ConstellationId, string>,
    (id) => MASTERY_NAMES[id]
)

const russianItemNames: Partial<Record<ItemId, string>> = {
    boots: 'Старые сапоги',
    food: 'Яблоко',
    old_sword: 'Старый меч',
    simple_sword: 'Простой меч',
}

export const itemMessages = withAuthoredRussian(
    {
        lich_heart: 'Lich’s heart',
        bone: 'Bone',
        wolf_fang: 'Wolf fang',
        axe: 'Axe',
        stone_axe: 'Stone axe',
        pickaxe: 'Pickaxe',
        stone: 'Stone',
        brushwood: 'Brushwood',
        sapling: 'Sapling',
        herbs: 'Medicinal herbs',
        common_herb: 'Common herb',
        magical_herb: 'Magical herb',
        poisonous_herb: 'Poisonous herb',
        unknown_herb: 'Some kind of herb',
        grain: 'Grain',
        wheat_seed: 'Wheat seeds',
        fiber: 'Fiber',
        scrap: 'Iron',
        iron_ore: 'Iron ore',
        wood: 'Timber',
        slime_heart: 'Slime heart',
        boots: 'Old Boots',
        warrior_boots: "Warrior's boots",
        traveler_boots: "Traveler's boots",
        padded_armor: 'Padded armor',
        chainmail: 'Chainmail',
        scout_jacket: "Scout's jacket",
        food: 'Apple',
        bread: 'Bread',
        rusks: 'Rusks',
        apple_pie: 'Apple pie',
        bitter_bun: 'Bitter bun',
        charm_bun: 'Enchanted bun',
        road_flatbread: 'Trail flatbread',
        spoiled_food: 'Spoiled food',
        old_sword: 'Old Sword',
        simple_sword: 'Simple Sword',
        short_sword: 'Short sword',
        long_sword: 'Longsword',
        dueling_sword: 'Duelling sword',
        heavy_sword: 'Heavy sword',
        slingshot: 'Slingshot',
        old_bow: 'Old bow',
        simple_bow: 'Simple bow',
        short_bow: 'Short bow',
        long_bow: 'Longbow',
        hunting_bow: 'Hunting bow',
        old_wand: 'Old wand',
        simple_wand: 'Simple wand',
        fire_wand: 'Fire wand',
        oak_staff: 'Oak staff',
        archmage_staff: 'Archmage’s staff',
        wooden_shield: 'Wooden shield',
        reinforced_shield: 'Reinforced shield',
        iron_shield: 'Iron shield',
        wooden_arrow: 'Wooden arrow',
        iron_arrow: 'Iron-tipped arrow',
        hearth_amulet: 'Mother’s Ember',
        blessed_hearth_amulet: 'Blessed Mother’s Ember',
        road_amulet: 'Traveller’s Knot',
        blessed_road_amulet: 'Blessed Traveller’s Knot',
        lantern_amulet: 'Archivist’s Eye',
        blessed_lantern_amulet: 'Blessed Archivist’s Eye',
        grave_amulet: 'Seal of Ash',
        blessed_grave_amulet: 'Blessed Seal of Ash',
        torch: 'Torch',
        lantern: 'Lantern',
        plot_deed: 'Plot deed',
        door_key: 'Door key',
        map_paper: 'Map paper',
        quill: 'Quill',
        map_ink: 'Map ink',
        cartographic_map: 'Paper map',
        zombie_heart: 'Zombie heart',
    } satisfies Record<ItemId, string>,
    (id) => russianItemNames[id] ?? ITEM_DEFINITIONS[id].name
)

type DescribedItemId = Exclude<ItemId, 'food' | 'old_sword' | 'simple_sword'>
const herbDescriptions = {
    common_herb: 'Обычная трава. Складывается до 9 штук в ячейке.',
    magical_herb: 'Трава с магическими свойствами. Складывается до 9 штук в ячейке.',
    unknown_herb: 'Злата может научить тебя различать травы.',
} as const
export const itemDescriptions = withAuthoredRussian(
    {
        ...armoryDescriptions,
        plot_deed: 'Entitles the bearer to remodel the indicated plot.',
        door_key: 'Fits the matching lock until it is replaced.',
        map_paper: 'A sheet for a new map or copy.',
        quill: 'A pen for sketching maps. It wears with use.',
        map_ink: 'Ink used to draw or copy map entries.',
        cartographic_map: 'A drawn map. Read it in the Map tab.',
        lich_heart: 'A heart sealed in ash. The bond lasts as long as it remains in its own chest.',
        bone: 'Take the bone from the body within a minute to keep the skeleton down. Bones of the Old Road requires two bones. A worker’s request takes one.',
        wolf_fang:
            'A trophy from a defeated wolf. If a worker spotted a wolf, bring Mira one fang and report that the area is clear.',
        axe: 'Chops trees with little wear. Can be used in combat.',
        stone_axe: 'An inexpensive axe. Chops wood, but wears out sooner than an iron axe.',
        pickaxe: 'A sturdy tool for mining stone and iron ore.',
        stone: 'Mined stone. Occupies a separate inventory slot.',
        brushwood: 'Dry twigs for kindling and city heating. Stacks up to 9 per slot.',
        sapling:
            'Plant on clear ground to grow a mature forest tree in 10 minutes. Remove any stump first. Stacks up to 15 per slot.',
        herbs: 'An ingredient for trail food. Stacks up to 9 per slot.',
        common_herb: 'Ordinary grass. Stacks up to 9 per slot.',
        magical_herb: 'A herb with magical properties. Stacks up to 9 per slot.',
        poisonous_herb: 'A poisonous herb. Learn to handle it safely from the herbalist stars.',
        unknown_herb: 'Zlata can teach you to identify herbs.',
        grain: 'Harvested wheat for baking bread. Stacks up to 9 per slot.',
        wheat_seed:
            'Use one seed to sow a wheat plot. Found in chests and sometimes collected with the harvest. Stacks up to 15 per slot.',
        fiber: 'Tough plant fiber used in crafting.',
        scrap: 'Smelted metal for making weapons and tools.',
        iron_ore: 'Ore for smelting iron in a furnace.',
        wood: 'A crafting material. Occupies a separate inventory slot.',
        slime_heart:
            'A heart from a hostile slime. Mira takes three hearts for Clear the Trails and another three for the Bell of Memory.',
        boots: 'Reduces how far your footsteps can be heard by 10%.',
        warrior_boots: 'Adds 10 percentage points to dodge chance.',
        traveler_boots: 'Increases movement speed by 5%.',
        padded_armor: 'Adds 2 armor against physical damage.',
        chainmail: 'Adds 4 armor against physical damage.',
        scout_jacket: 'Adds 5 percentage points to dodge chance.',
        bread: 'Restores 35 HP. Keeps for 30 minutes before storage bonuses.',
        rusks: 'Restores 20 HP. Keeps for 5 hours before storage bonuses.',
        apple_pie: 'Restores 50 HP. Keeps for 45 minutes before storage bonuses.',
        bitter_bun: 'Restores 75 HP. Keeps for 30 minutes before storage bonuses.',
        charm_bun: 'Restores 40 HP and 40 mana. Keeps for 30 minutes before storage bonuses.',
        road_flatbread: 'Restores 40 energy. Keeps for 2 hours before storage bonuses.',
        spoiled_food: 'The food has spoiled and is inedible.',
        torch: 'Lights your path underground while equipped in the light slot.',
        lantern: 'Equip in the light slot. A lantern lights a wider area than a torch.',
        zombie_heart: 'Take the heart from the body within a minute to keep the Fat Zombie down.',
    } satisfies Record<DescribedItemId, string>,
    (id) =>
        id === 'common_herb' || id === 'magical_herb' || id === 'unknown_herb'
            ? herbDescriptions[id]
            : (ITEM_DEFINITIONS[id].description ?? '')
)

export const deityMessages = {
    grave: ['Хранитель Праха', 'Ash Guardian'],
    hearth: ['Угольная Мать', 'Coal Mother'],
    lantern: ['Слепой Архивариус', 'Blind Archivist'],
    road: ['Безымянный Путник', 'Nameless Wanderer'],
} as const satisfies Record<DeityId, readonly [string, string]>

export const deityDomains = {
    grave: ['Покой нежити и холод живым', 'Rest for the undead and cold for the living'],
    hearth: ['Исцеление и возвращение к жизни', 'Healing and restoration of life'],
    lantern: ['Ясность мысли и восстановление маны', 'Clarity of mind and mana recovery'],
    road: ['Выносливость и дальняя дорога', 'Endurance and long journeys'],
} as const satisfies Record<DeityId, readonly [string, string]>

export const deityOmens = {
    benevolent: [
        'Знаки обещают благосклонность, но не дают гарантий.',
        'The signs suggest favor, but offer no guarantees.',
    ],
    neutral: [
        'Знаки противоречивы. Ответ божества неясен.',
        'The signs conflict. The deity’s answer is unclear.',
    ],
    wrathful: [
        'В знаках чувствуется раздражение. Чуда можно не дождаться.',
        'The signs suggest displeasure. A miracle may never come.',
    ],
    vague: [
        'Знаки едва различимы. Воля божества непостижима.',
        'The signs are barely discernible. The deity’s will is unknowable.',
    ],
} as const
