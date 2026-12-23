import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { forgottenBarrows, sampleCity, sampleDungeon } from '@/game/testing/cartographyFixtures'
import { renderVueStory } from '@/shared/lib/storybook'

import CartographyDrawing from './CartographyDrawing.vue'

type Args = InstanceType<typeof CartographyDrawing>['$props']
const meta = {
    title: 'Pages/Gameplay/CartographyDrawing',
    args: { area: sampleCity, miniature: false, position: { x: 18, y: 16 } },
    argTypes: {
        area: { control: 'object' },
        floor: { control: 'object' },
        stairs: { control: 'object' },
        position: { control: 'object' },
        markers: { control: 'object' },
        miniature: { control: 'boolean' },
        overview: { control: 'boolean' },
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {
    render(args) {
        const host = renderVueStory(CartographyDrawing, args)
        host.style.maxWidth = '640px'
        return host
    },
}
export const Dungeon: Story = {
    args: { area: undefined, floor: sampleDungeon, position: { x: 21, y: 13 } },
    render: Default.render,
}
export const RiverBridge: Story = {
    args: { area: forgottenBarrows, position: undefined },
    render: Default.render,
}
export const WithoutPosition: Story = {
    args: { position: undefined },
    render: Default.render,
}

export const PersonalMarkers: Story = {
    args: {
        markers: [
            {
                id: 'my-gate',
                name: 'Место встречи',
                number: 2,
                position: { x: 8, y: 17 },
                locationId: sampleCity.id,
            },
        ],
    },
    render: Default.render,
}
