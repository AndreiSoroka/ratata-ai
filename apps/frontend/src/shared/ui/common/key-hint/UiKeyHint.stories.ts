import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import { UiKeyHint, type UiKeyHintProps } from './index'

const meta = {
    title: 'Shared/Common/UiKeyHint',
    args: {
        text: '↑↓ / W S — выбор · F / Enter — выполнить · Esc — закрыть',
        keys: ['↑', '↓', 'W', 'S', 'F', 'Enter', 'Esc'],
        size: 20,
        variant: 'light',
    },
    argTypes: {
        text: { control: 'text' },
        keys: { control: 'object', description: 'Обозначения клавиш в тексте подсказки' },
        size: { control: { type: 'number', min: 12, max: 48, step: 2 } },
        variant: { control: 'select', options: ['light', 'dark'] },
    },
    render: (args) => renderVueStory(UiKeyHint, args),
} satisfies Meta<UiKeyHintProps>
export default meta

type Story = StoryObj<UiKeyHintProps>
export const Default: Story = {}
export const Shortcuts: Story = {
    args: {
        text: 'WASD to navigate · Shift+Tab/E to reverse · Shift+1–4 to assign',
        keys: ['WASD', 'Shift', 'Tab', 'E', '1–4'],
        variant: 'dark',
    },
}
