import type { CartographySupplyId } from './cartography'
import type { ItemDefinition } from './inventory'

export const CARTOGRAPHY_ITEMS = {
    map_paper: {
        id: 'map_paper',
        name: 'Бумага',
        price: 2,
        maxStack: 9,
        description: 'Расходуется при создании нового листа карты.',
    },
    quill: {
        id: 'quill',
        name: 'Писчее перо',
        price: 4,
        maxDurability: 60,
        description: 'Перо изнашивается при зарисовке местности и копировании.',
    },
    map_ink: {
        id: 'map_ink',
        name: 'Флакон чернил',
        price: 3,
        maxDurability: 40,
        description: 'Чернила для зарисовок и копий карт.',
    },
    cartographic_map: {
        id: 'cartographic_map',
        name: 'Карта',
        description: 'Зарисованный лист можно прочесть на вкладке «Карта».',
    },
} satisfies Record<CartographySupplyId | 'cartographic_map', ItemDefinition>
