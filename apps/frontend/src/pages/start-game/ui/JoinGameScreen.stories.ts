import { heroClasses } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import JoinGameScreen from './JoinGameScreen.vue'

type StoryArgs = InstanceType<typeof JoinGameScreen>['$props']
const meta = {
    title: 'Pages/start-game/JoinGameScreen',
    args: {
        nickname: 'Мира',
        heroClass: 'cleric',
        joining: false,
        readiness: 'ready',
        errorMessage: '',
    },
    argTypes: {
        nickname: { control: 'text' },
        heroClass: { options: heroClasses, control: 'select' },
        joining: { control: 'boolean' },
        readiness: {
            options: ['checking', 'ready', 'ai_unavailable', 'connection_error'],
            control: 'select',
        },
        errorMessage: { control: 'text' },
    },
    render: (args) => renderVueStory(JoinGameScreen, { ...args }, { padding: '0' }),
} satisfies Meta<StoryArgs>
export default meta

export const Default: StoryObj<StoryArgs> = {}
