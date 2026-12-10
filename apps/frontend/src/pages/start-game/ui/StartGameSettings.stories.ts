import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import StartGameSettings from './StartGameSettings.vue'

type StoryArgs = InstanceType<typeof StartGameSettings>['$props']
const meta = {
    title: 'Pages/start-game/StartGameSettings',
    args: { href: 'http://127.0.0.1:3002/' },
    argTypes: { href: { control: 'text' } },
    render: (args) => renderVueStory(StartGameSettings, { ...args }, { background: '#172820' }),
} satisfies Meta<StoryArgs>
export default meta

export const Default: StoryObj<StoryArgs> = {}
