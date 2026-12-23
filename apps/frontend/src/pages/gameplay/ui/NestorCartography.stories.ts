import type { CartographyNestorSnapshot, CartographySnapshot } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import NestorCartography from './NestorCartography.vue'

const order: CartographyNestorSnapshot['orders'][number] = {
    id: 'archive-copy',
    name: 'Земли Новогорода',
    coverage: 3,
    remaining: 4,
    waiting: { reason: 'queued' },
}
const supplies: CartographyNestorSnapshot['supplies'] = [
    { itemId: 'map_paper', stock: 6, price: 2 },
    { itemId: 'quill', stock: 2, price: 4 },
    { itemId: 'map_ink', stock: 2, price: 3 },
]

const view: CartographySnapshot = {
    learned: true,
    canCopy: false,
    canMerge: false,
    columns: 5,
    rows: 5,
    maps: [],
    surveys: [],
    nestor: {
        supplies,
        offerMaps: [{ key: 'surface', name: order.name, coverage: order.coverage, price: 8 }],
        orders: [order],
    },
}

type Props = InstanceType<typeof NestorCartography>['$props']
const meta = {
    title: 'Pages/Gameplay/NestorCartography',
    args: { view, gold: 12, serverTime: 50_000 },
    render: (args) => renderVueStory(NestorCartography, args),
} satisfies Meta<Props>
export default meta
type Story = StoryObj<Props>

export const Default: Story = {}
export const MissingSupplies: Story = {
    args: {
        view: {
            ...view,
            nestor: {
                ...view.nestor!,
                supplies: supplies.map((supply) => ({
                    ...supply,
                    stock: supply.itemId === 'quill' ? supply.stock : 0,
                })),
                orders: [
                    {
                        ...order,
                        waiting: {
                            reason: 'missing_supplies',
                            missing: [
                                { itemId: 'map_paper', quantity: 1 },
                                { itemId: 'map_ink', quantity: 2 },
                            ],
                        },
                    },
                ],
            },
        },
    },
}
