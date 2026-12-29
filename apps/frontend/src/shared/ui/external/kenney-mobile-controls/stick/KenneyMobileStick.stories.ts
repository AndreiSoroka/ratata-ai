import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import { KenneyMobileStick, type KenneyMobileStickProps } from './index'

const axis = { control: { type: 'range', min: -1, max: 1, step: 0.05 } } as const
const meta = {
    title: 'Shared/External/kenney-mobile-controls/KenneyMobileStick',
    args: { x: 0, y: 0, active: false },
    argTypes: { x: axis, y: axis, active: { control: 'boolean' } },
    render: (args) => renderVueStory(KenneyMobileStick, args),
} satisfies Meta<KenneyMobileStickProps>
export default meta
type Story = StoryObj<KenneyMobileStickProps>

export const Default: Story = {}
export const Active: Story = { args: { x: 1, y: -1, active: true } }
