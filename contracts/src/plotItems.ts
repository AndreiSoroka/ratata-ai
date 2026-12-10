import type { ItemDefinition } from './inventory'
export const PLOT_ITEM_IDS = ['plot_deed', 'door_key'] as const
export const PLOT_ITEMS: Record<
    (typeof PLOT_ITEM_IDS)[number],
    ItemDefinition
> = {
    plot_deed: {
        id: 'plot_deed',
        name: 'Грамота на участок',
        description:
            'Предъявитель вправе менять план участка и получить первый ключ у нового замка.',
    },
    door_key: {
        id: 'door_key',
        name: 'Ключ от дома',
        description:
            'Открывает определённый замок. После смены замка нужен новый ключ.',
    },
}
