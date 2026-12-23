import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { fn } from 'storybook/test'

import { atlasFixture, forgottenBarrows } from '@/game/testing/cartographyFixtures'
import { renderVueStory } from '@/shared/lib/storybook'

import CartographyMinimap from './CartographyMinimap.vue'

type Props = InstanceType<typeof CartographyMinimap>['$props']
const meta = {
    title: 'Pages/Gameplay/CartographyMinimap',
    args: { snapshot: atlasFixture().snapshot, onOpen: fn() },
    argTypes: { snapshot: { control: 'object' }, onOpen: { control: false } },
} satisfies Meta<Props>
export default meta
type Story = StoryObj<Props>

export const Default: Story = {
    render(args) {
        const host = renderVueStory(CartographyMinimap, args)
        host.style.setProperty('--game-hotbar-bottom', '0px')
        return host
    },
}
export const WithoutPosition: Story = {
    args: { snapshot: atlasFixture(false).snapshot },
    render: Default.render,
}
export const RiverBridge: Story = {
    args: { snapshot: atlasFixture(true, forgottenBarrows).snapshot },
    render: Default.render,
}
