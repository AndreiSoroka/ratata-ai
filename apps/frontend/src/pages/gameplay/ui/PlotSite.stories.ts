import type { PlotSnapshot } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { characterFixture } from '@/game/testing/characterFixture'
import { renderVueStory } from '@/shared/lib/storybook'

import { hut } from '../model/plotEditor'
import PlotSite from './PlotSite.vue'

const plot: PlotSnapshot = {
    id: 'nov-12',
    locationId: 'map-2-2',
    revision: 1,
    x: 7,
    y: 11,
    marker: { x: 160, y: 280 },
    blueprint: hut(),
    built: [],
    canEdit: true,
    canWork: true,
    complete: false,
    plannerName: 'Мира',
    level: 0,
    paused: false,
    stock: { stone: 2, wood: 6 },
    remaining: { wood: 14, fiber: 1, brushwood: 4 },
}
type Args = InstanceType<typeof PlotSite>['$props']
const meta = {
    title: 'Pages/Gameplay/PlotSite',
    args: {
        plot,
        working: false,
        player: characterFixture('hero', { inventory: [{ instanceId: 'wood-1', itemId: 'wood' }] }),
    },
    argTypes: { plot: { control: 'object' }, working: { control: 'boolean' } },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>
export const Default: Story = { render: (args) => renderVueStory(PlotSite, args) }
export const Working: Story = {
    ...Default,
    args: { working: true, plot: { ...plot, canEdit: false } },
}
