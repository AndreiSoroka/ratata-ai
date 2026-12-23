import type { ItemInstanceSnapshot, WorldObjectSnapshot } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import FurnacePanel from './FurnacePanel.vue'

type Props = InstanceType<typeof FurnacePanel>['$props']
const object: WorldObjectSnapshot = {
    id: 'smithy-furnace',
    kind: 'furnace',
    name: 'Печь',
    position: { x: 16, y: 8 },
    bounds: { x: 0, y: 0, width: 32, height: 16 },
    furnace: { status: 'idle' },
    depleted: false,
}
const inventory: ItemInstanceSnapshot[] = [
    { itemId: 'iron_ore', instanceId: 'ore' },
    { itemId: 'axe', instanceId: 'axe', durability: 0 },
    { itemId: 'brushwood', instanceId: 'sticks' },
    ...Array.from({ length: 5 }, (_, index) => ({
        itemId: 'wood' as const,
        instanceId: `log-${index}`,
    })),
]
const meta = {
    title: 'Pages/gameplay/FurnacePanel',
    args: { object, inventory },
    render: (args) => renderVueStory(FurnacePanel, args),
} satisfies Meta<Props>
export default meta
type Story = StoryObj<Props>

export const Default: Story = {}
export const MissingFuel: Story = {
    args: { inventory: inventory.slice(0, 5) },
}
export const Ready: Story = {
    args: { object: { ...object, furnace: { status: 'ready' } } },
}
