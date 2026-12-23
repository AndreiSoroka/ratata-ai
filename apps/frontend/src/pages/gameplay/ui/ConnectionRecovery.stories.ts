import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import ConnectionRecovery from './ConnectionRecovery.vue'

type StoryArgs = InstanceType<typeof ConnectionRecovery>['$props']
const meta = {
    title: 'Pages/gameplay/ConnectionRecovery',
    args: { state: 'reconnecting' },
    argTypes: {
        state: {
            control: 'select',
            options: ['reconnecting', 'failed', 'busy', 'unavailable', 'invalid', 'incompatible'],
        },
    },
    render: (args) => renderVueStory(ConnectionRecovery, args),
} satisfies Meta<StoryArgs>
export default meta

type Story = StoryObj<StoryArgs>
export const Default: Story = {}
export const Failed: Story = { args: { state: 'failed' } }
export const Busy: Story = { args: { state: 'busy' } }
export const Unavailable: Story = { args: { state: 'unavailable' } }
export const Invalid: Story = { args: { state: 'invalid' } }
export const Incompatible: Story = { args: { state: 'incompatible' } }
