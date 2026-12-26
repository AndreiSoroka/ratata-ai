import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h } from 'vue'

import { renderVueStory } from '@/shared/lib/storybook'

import { type KenneyInputIcon, KenneyInputPrompt, type KenneyInputPromptProps } from './index'
import { ATLAS_COLUMNS, ATLAS_SIZE, keyboardIcons } from './inputIcons'

const tiles = Array.from({ length: ATLAS_SIZE }, (_, index) => `tile-${index}` as const)
const meta = {
    title: 'Shared/External/KenneyInputPrompt',
    args: { icon: 'F', variant: 'light', size: 32 },
    argTypes: {
        icon: { control: 'select', options: [...keyboardIcons, ...tiles] },
        variant: {
            control: 'select',
            options: ['light', 'dark'],
            description: 'Цвет именованных клавиш. Номер плитки выбирает оригинал из атласа.',
        },
        size: { control: { type: 'number', min: 1, max: 80, step: 1 } },
        label: {
            control: 'text',
            description:
                'Доступное имя. По умолчанию читается название клавиши. Пустая строка скрывает пиктограмму от диктора.',
        },
    },
    parameters: { backgrounds: { disable: false } },
} satisfies Meta<KenneyInputPromptProps>
export default meta
type Story = StoryObj<KenneyInputPromptProps>

export const Default: Story = {
    render: (args) => renderVueStory(KenneyInputPrompt, args),
}

function prompt(icon: KenneyInputIcon, variant?: 'light' | 'dark') {
    return h(KenneyInputPrompt, {
        icon,
        variant,
        title: icon,
        label: icon,
        size: variant ? 32 : 16,
    })
}

export const Keyboard: Story = {
    parameters: { controls: { disable: true } },
    render: () =>
        renderVueStory(
            () =>
                h(
                    'div',
                    { 'data-testid': 'keyboards', style: 'display:grid;gap:24px;max-width:640px' },
                    (['light', 'dark'] as const).map((variant) =>
                        h(
                            'div',
                            { style: 'display:flex;flex-wrap:wrap;align-items:center;gap:4px' },
                            keyboardIcons.map((icon) => prompt(icon, variant))
                        )
                    )
                ),
            {}
        ),
}

export const Atlas: Story = {
    parameters: { controls: { disable: true } },
    render: () =>
        renderVueStory(
            () =>
                h(
                    'div',
                    {
                        'data-testid': 'input-atlas',
                        style: 'display:flex;flex-wrap:wrap;width:fit-content',
                    },
                    [0, 1].map((half) =>
                        h(
                            'div',
                            {
                                style: `display:grid;grid-template-columns:repeat(${ATLAS_COLUMNS / 2},16px)`,
                            },
                            tiles
                                .filter(
                                    (_, index) =>
                                        Math.floor(
                                            (index % ATLAS_COLUMNS) / (ATLAS_COLUMNS / 2)
                                        ) === half
                                )
                                .map((icon) => prompt(icon))
                        )
                    )
                ),
            {}
        ),
}
