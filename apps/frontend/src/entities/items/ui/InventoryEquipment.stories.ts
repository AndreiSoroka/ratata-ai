import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import InventoryEquipment from './InventoryEquipment.vue'

type Args = InstanceType<typeof InventoryEquipment>['$props']

const meta = {
    title: 'Entities/items/InventoryEquipment',
    args: {
        character: {
            archetype: 'human',
            equipment: {
                weapon: { instanceId: 'axe', itemId: 'axe', durability: 700 },
                offhand: { instanceId: 'shield', itemId: 'iron_shield', durability: 160 },
                boots: { instanceId: 'warrior-boots', itemId: 'warrior_boots' },
                light: { instanceId: 'lantern', itemId: 'lantern' },
                body: { instanceId: 'chainmail', itemId: 'chainmail' },
            },
        },
    },
    argTypes: {
        character: { control: 'object' },
        changingEquipment: { control: 'boolean' },
        selection: {
            control: 'select',
            options: [undefined, 'weapon', 'offhand', 'body', 'boots', 'light', 'ammo'],
        },
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {
    render(args) {
        const host = renderVueStory(InventoryEquipment, args)
        host.style.maxInlineSize = '288px'
        return host
    },
}
export const EmptyEquipment: Story = {
    ...Default,
    args: { character: { archetype: 'human', equipment: {} } },
}
export const Bow: Story = {
    ...Default,
    args: {
        character: {
            archetype: 'human',
            equipment: { weapon: { itemId: 'long_bow', instanceId: 'bow', durability: 203 } },
            ammunition: { itemId: 'wooden_arrow', quantity: 28 },
        },
    },
}
export const Broken: Story = {
    ...Default,
    args: {
        character: {
            archetype: 'human',
            equipment: {
                weapon: { itemId: 'old_wand', instanceId: 'wand', durability: 0 },
                offhand: { itemId: 'hearth_amulet', instanceId: 'charm', durability: 39 },
            },
        },
    },
}
