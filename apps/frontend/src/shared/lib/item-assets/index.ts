import type { ItemId } from '@my-game-ratata/contracts'
import { ITEM_DEFINITIONS } from '@my-game-ratata/contracts'

const itemAssetRoot = '/game/assets/items/16x16-rpg-item-pack'

export interface ItemAssetDefinition {
    id: ItemId
    label: string
    src: string
}

export const itemAssetCatalog: Record<ItemId, ItemAssetDefinition> = {
    axe: nativeItemAsset('axe'),
    stone_axe: nativeItemAsset('stone_axe'),
    pickaxe: nativeItemAsset('pickaxe'),
    stone: nativeItemAsset('stone'),
    sapling: nativeItemAsset('sapling'),
    brushwood: nativeItemAsset('brushwood'),
    boots: itemAsset('boots', 'Item__48.png'),
    warrior_boots: itemAsset('warrior_boots', 'Item__49.png'),
    traveler_boots: itemAsset('traveler_boots', 'Item__51.png'),
    padded_armor: itemAsset('padded_armor', 'Item__57.png'),
    chainmail: itemAsset('chainmail', 'Item__58.png'),
    scout_jacket: itemAsset('scout_jacket', 'Item__56.png'),
    food: itemAsset('food', 'Item__64.png'),
    bread: pngItemAsset('bread'),
    rusks: pngItemAsset('rusks'),
    apple_pie: pngItemAsset('apple_pie'),
    bitter_bun: pngItemAsset('bitter_bun'),
    charm_bun: pngItemAsset('charm_bun'),
    road_flatbread: pngItemAsset('road_flatbread'),
    spoiled_food: pngItemAsset('spoiled_food'),
    fiber: nativeItemAsset('fiber'),
    grain: nativeItemAsset('grain'),
    wheat_seed: nativeItemAsset('wheat_seed'),
    bone: nativeItemAsset('bone'),
    wolf_fang: nativeItemAsset('wolf_fang'),
    lich_heart: nativeItemAsset('lich_heart'),
    herbs: nativeItemAsset('herbs'),
    common_herb: nativeItemAsset('common_herb'),
    magical_herb: nativeItemAsset('magical_herb'),
    poisonous_herb: nativeItemAsset('poisonous_herb'),
    unknown_herb: nativeItemAsset('unknown_herb'),
    old_sword: itemAsset('old_sword', 'Item__02.png'),
    simple_sword: itemAsset('simple_sword', 'Item__00.png'),
    scrap: nativeItemAsset('scrap'),
    iron_ore: nativeItemAsset('iron_ore'),
    wood: nativeItemAsset('wood'),
    torch: nativeItemAsset('torch'),
    lantern: nativeItemAsset('lantern'),
    slime_heart: {
        id: 'slime_heart',
        label: ITEM_DEFINITIONS.slime_heart.name,
        src: '/game/assets/items/slime-heart.svg',
    },
    zombie_heart: nativeItemAsset('zombie_heart'),
    plot_deed: nativeItemAsset('plot_deed'),
    door_key: nativeItemAsset('door_key'),
    map_paper: pngItemAsset('map_paper'),
    quill: pngItemAsset('quill'),
    map_ink: pngItemAsset('map_ink'),
    cartographic_map: pngItemAsset('cartographic_map'),
}

export const itemAssetList = Object.values(itemAssetCatalog)

function itemAsset(id: ItemId, fileName: string): ItemAssetDefinition {
    return {
        id,
        label: ITEM_DEFINITIONS[id].name,
        src: `${itemAssetRoot}/${fileName}`,
    }
}

function nativeItemAsset(id: ItemId): ItemAssetDefinition {
    return { id, label: ITEM_DEFINITIONS[id].name, src: `/game/assets/items/${id}.svg` }
}

function pngItemAsset(id: ItemId): ItemAssetDefinition {
    return { id, label: ITEM_DEFINITIONS[id].name, src: `/game/assets/items/${id}.png` }
}
