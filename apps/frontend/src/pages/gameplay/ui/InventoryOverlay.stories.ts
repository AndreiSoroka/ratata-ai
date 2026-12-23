import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { characterFixture } from '@/game/testing/characterFixture'
import { renderVueStory } from '@/shared/lib/storybook'

import InventoryOverlay from './InventoryOverlay.vue'

type Args = InstanceType<typeof InventoryOverlay>['$props']
function character(equipped = false) {
    return characterFixture('self', {
        inventory: [
            { instanceId: 'apple', itemId: 'food', quantity: 5 },
            { instanceId: 'grain', itemId: 'grain', quantity: 3 },
            { instanceId: 'herbs', itemId: 'herbs', quantity: 9 },
            { instanceId: 'sword', itemId: 'simple_sword', durability: 160 },
            { instanceId: 'torch', itemId: 'torch' },
        ],
        equipment: equipped
            ? {
                  weapon: { instanceId: 'axe', itemId: 'axe', durability: 700 },
                  offhand: { instanceId: 'shield', itemId: 'wooden_shield', durability: 90 },
                  boots: { instanceId: 'traveler-boots', itemId: 'traveler_boots' },
                  light: { instanceId: 'lantern', itemId: 'lantern' },
                  body: { instanceId: 'padded-armor', itemId: 'padded_armor' },
              }
            : {},
    })
}
const meta = {
    title: 'Pages/Gameplay/InventoryOverlay',
    args: { character: character(), chests: [], gold: 12 },
    argTypes: {
        character: { control: 'object' },
        chests: { control: 'object' },
        gold: { control: 'number' },
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {
    render(args) {
        const host = renderVueStory(InventoryOverlay, args, { padding: '0', background: '#354137' })
        host.style.minHeight = '100dvh'
        return host
    },
}
export const UserInventory: Story = { ...Default }
export const Equipment: Story = { ...Default, args: { character: character(true) } }
export const Archery: Story = {
    ...Default,
    args: {
        character: characterFixture('archer', {
            equipment: { weapon: { instanceId: 'bow', itemId: 'long_bow', durability: 161 } },
            ammunition: { itemId: 'wooden_arrow', quantity: 32 },
            inventory: [
                { instanceId: 'wooden', itemId: 'wooden_arrow', quantity: 32 },
                { instanceId: 'iron', itemId: 'iron_arrow', quantity: 20 },
                { instanceId: 'amulet', itemId: 'blessed_lantern_amulet' },
                { instanceId: 'sword', itemId: 'dueling_sword' },
                { instanceId: 'sling', itemId: 'slingshot', durability: 0 },
                { instanceId: 'offhand', itemId: 'iron_shield' },
            ],
        }),
    },
}

export const ChangingEquipment: Story = {
    ...Default,
    args: {
        character: {
            ...character(true),
            equipmentChange: {
                id: 'swap-weapon',
                action: 'swap',
                slot: 'weapon',
                itemId: 'simple_sword',
                startedAt: 0,
                completesAt: 2000,
            },
        },
        serverTime: 1200,
    },
}

export const UnidentifiedHerbs: Story = {
    ...Default,
    args: {
        character: characterFixture('self', {
            inventory: Array.from({ length: 5 }, (_, index) => ({
                instanceId: `sample-${index}`,
                itemId: 'unknown_herb',
            })),
        }),
    },
}

export const IdentifiedHerbs: Story = {
    ...Default,
    args: {
        character: characterFixture('self', {
            inventory: [
                { instanceId: 'sample-0', itemId: 'herbs', quantity: 2 },
                { instanceId: 'sample-1', itemId: 'poisonous_herb' },
                { instanceId: 'sample-2', itemId: 'common_herb' },
                { instanceId: 'sample-3', itemId: 'magical_herb' },
            ],
        }),
    },
}
