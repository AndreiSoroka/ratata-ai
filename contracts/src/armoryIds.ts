export const arrowItemIds = ['wooden_arrow', 'iron_arrow'] as const
export type ArrowItemId = (typeof arrowItemIds)[number]
export function isArrowItem(id: unknown): id is ArrowItemId {
    return arrowItemIds.some((type) => type === id)
}

export const extraGearIds = [
    'short_sword',
    'long_sword',
    'dueling_sword',
    'heavy_sword',
    'slingshot',
    'old_bow',
    'simple_bow',
    'short_bow',
    'long_bow',
    'hunting_bow',
    'old_wand',
    'simple_wand',
    'fire_wand',
    'oak_staff',
    'archmage_staff',
    'wooden_shield',
    'reinforced_shield',
    'iron_shield',
    'hearth_amulet',
    'road_amulet',
    'lantern_amulet',
    'grave_amulet',
    'blessed_hearth_amulet',
    'blessed_road_amulet',
    'blessed_lantern_amulet',
    'blessed_grave_amulet',
] as const
