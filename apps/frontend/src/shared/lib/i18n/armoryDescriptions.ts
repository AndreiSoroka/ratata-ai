import { ITEM_DEFINITIONS, type ItemId } from '@my-game-ratata/contracts'
function amuletDescription(id: ItemId, deity: string) {
    const bonus = ITEM_DEFINITIONS[id].amulet!.chanceBonus
    return `Raises the chance of an answer from the ${deity} by ${Math.round(bonus * 100)} percentage points.`
}
export const armoryDescriptions = {
    short_sword: 'Light blade with a shorter recovery between swings.',
    long_sword: 'A slower single-target swing with a wider and longer reach.',
    dueling_sword: 'Adds 10 percentage points to critical hit chance.',
    heavy_sword: 'Slower strikes with a 5 percentage point bonus to stun chance.',
    slingshot: 'Quick Shot only. Fires free pebbles up to three tiles.',
    old_bow: 'Fires wooden or iron-tipped arrows. Wears out quickly.',
    simple_bow: 'Adds 10% damage to both shots.',
    short_bow: 'Both shots recharge 20% faster but travel one tile less.',
    long_bow: 'Adds two tiles of range and 20% damage. Cooldown is 25% longer.',
    hunting_bow: 'Adds 10 percentage points to the critical hit chance of both shots.',
    old_wand: 'Increases spell damage by 5%.',
    simple_wand: 'Increases spell damage by 10%.',
    fire_wand: 'Increases fire spell damage by 20%.',
    oak_staff: 'Increases spell damage by 25%.',
    archmage_staff: 'Increases spell damage by 35%.',
    wooden_shield: 'Adds 1 armor against physical damage.',
    reinforced_shield: 'Adds 2 armor against physical damage.',
    iron_shield: 'Adds 3 armor against physical damage.',
    wooden_arrow: 'Standard bow ammunition. One arrow is spent on release.',
    iron_arrow: 'Adds 2 base damage. One arrow is spent on release.',
    hearth_amulet: amuletDescription('hearth_amulet', 'Coal Mother'),
    blessed_hearth_amulet: amuletDescription('blessed_hearth_amulet', 'Coal Mother'),
    road_amulet: amuletDescription('road_amulet', 'Nameless Wanderer'),
    blessed_road_amulet: amuletDescription('blessed_road_amulet', 'Nameless Wanderer'),
    lantern_amulet: amuletDescription('lantern_amulet', 'Blind Archivist'),
    blessed_lantern_amulet: amuletDescription('blessed_lantern_amulet', 'Blind Archivist'),
    grave_amulet: amuletDescription('grave_amulet', 'Ash Guardian'),
    blessed_grave_amulet: amuletDescription('blessed_grave_amulet', 'Ash Guardian'),
} as const satisfies Partial<Record<ItemId, string>>
