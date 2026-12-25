import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import InventoryItemDetails from './InventoryItemDetails.vue'

type Args = InstanceType<typeof InventoryItemDetails>['$props']

const meta = {
    title: 'Entities/items/InventoryItemDetails',
    args: { item: { instanceId: 'herbs', itemId: 'herbs', quantity: 7 }, hasNearbyChest: true },
    argTypes: {
        item: { control: 'object' },
        hasNearbyChest: { control: 'boolean' },
        changingEquipment: { control: 'boolean' },
        canEat: { control: 'boolean' },
        canEquip: { control: 'boolean' },
        equipment: { control: 'object' },
        selectedAmmo: { control: 'select', options: [undefined, 'wooden_arrow', 'iron_arrow'] },
        realTime: { control: 'number' },
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {
    render: (args) => renderVueStory(InventoryItemDetails, args),
}

export const Consumable: Story = {
    ...Default,
    args: { item: { instanceId: 'apple-stack', itemId: 'food', quantity: 2 } },
}
export const FreshFood: Story = {
    ...Default,
    args: {
        item: { instanceId: 'flatbread', itemId: 'road_flatbread', expiresAt: 721_000 },
        realTime: 1_000,
    },
}
export const SpoiledFood: Story = {
    args: {
        item: { instanceId: 'spoiled', itemId: 'spoiled_food' },
        hasNearbyChest: false,
    },
    render: (args) =>
        renderVueStory(InventoryItemDetails, args, { background: 'var(--vt-c-black-soft)' }),
}
export const Plantable: Story = {
    ...Default,
    args: { item: { instanceId: 'sapling', itemId: 'sapling' } },
}
export const Equipment: Story = {
    ...Default,
    args: { item: { instanceId: 'axe', itemId: 'axe', durability: 9 } },
}
export const Amulet: Story = {
    ...Default,
    args: {
        item: { instanceId: 'blessing', itemId: 'blessed_hearth_amulet' },
        equipment: { weapon: { instanceId: 'wand', itemId: 'simple_wand' } },
    },
}
export const Ammunition: Story = {
    ...Default,
    args: {
        item: { instanceId: 'arrows', itemId: 'iron_arrow', quantity: 24 },
        selectedAmmo: 'wooden_arrow',
    },
}
