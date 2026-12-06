import {
    COOKING_RECIPE_IDS,
    COOKING_RECIPES,
    type OvenCookingSnapshot,
} from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import OvenPanel from './OvenPanel.vue'

type Props = InstanceType<typeof OvenPanel>['$props']
const cooking: OvenCookingSnapshot = {
    successChance: 0.5,
    durationMs: 50_000,
    recipes: COOKING_RECIPE_IDS.map((recipeId) => ({
        recipeId,
        missingStars: [...COOKING_RECIPES[recipeId].requiredStars],
    })),
}
const meta = {
    title: 'Pages/gameplay/OvenPanel',
    args: {
        ovenId: 'bakery-oven',
        oven: { status: 'idle', cooking },
        inventory: [
            { itemId: 'grain', instanceId: 'grain', quantity: 9 },
            { itemId: 'wood', instanceId: 'log-1' },
            { itemId: 'wood', instanceId: 'log-2' },
        ],
        serverTime: 50_000,
        realTime: 250_000,
    },
    argTypes: {
        ovenId: { control: 'text' },
        oven: { control: 'object' },
        inventory: { control: 'object' },
        serverTime: { control: 'number' },
        realTime: { control: 'number' },
    },
    render: (args) => renderVueStory(OvenPanel, args),
} satisfies Meta<Props>
export default meta
type Story = StoryObj<Props>

export const Default: Story = {}
export const Working: Story = {
    args: {
        oven: {
            status: 'working',
            batchId: 'batch-1',
            recipeId: 'bread',
            quantity: 3,
            readyAt: 73_000,
            cooking,
        },
    },
}
export const Ready: Story = {
    args: {
        oven: {
            status: 'ready',
            batchId: 'batch-1',
            itemId: 'bread',
            quantity: 2,
            ownerOnlyUntil: 80_000,
            canCollect: true,
            cooking,
        },
    },
}
export const Reserved: Story = {
    args: {
        oven: {
            status: 'ready',
            batchId: 'batch-1',
            itemId: 'bread',
            quantity: 1,
            ownerOnlyUntil: 80_000,
            canCollect: false,
            cooking,
        },
    },
}
export const Burnt: Story = {
    args: { oven: { status: 'burnt', batchId: 'batch-1', cooking } },
}
