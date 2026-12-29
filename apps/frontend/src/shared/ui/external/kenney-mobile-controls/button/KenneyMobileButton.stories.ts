import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h } from 'vue'

import { renderVueStory, type StorySlot, storySlot, storySlotControl } from '@/shared/lib/storybook'

import { KenneyInputPrompt } from '../../kenney-input-prompts-pixel'
import {
    KenneyMobileButton,
    type KenneyMobileButtonIcon,
    type KenneyMobileButtonProps,
} from './index'
import { mobileButtonIcons } from './mobileButtonIcons'

type Args = KenneyMobileButtonProps & { content: StorySlot; disabled: boolean }
const icons = Object.keys(mobileButtonIcons) as KenneyMobileButtonIcon[]
const meta = {
    title: 'Shared/External/kenney-mobile-controls/KenneyMobileButton',
    args: { label: 'Атака', icon: 'sword', active: false, disabled: false, content: 'none' },
    argTypes: {
        label: { control: 'text' },
        icon: { control: 'select', options: icons },
        active: { control: 'boolean' },
        disabled: { control: 'boolean' },
        content: storySlotControl('Вместо значка'),
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {
    render: ({ content, ...props }) =>
        renderVueStory(
            () =>
                h(KenneyMobileButton, props, {
                    default: storySlot(
                        content,
                        'F',
                        () => h(KenneyInputPrompt, { icon: 'F', size: 24 }),
                        { inline: true }
                    ),
                }),
            {}
        ),
}

export const Variants: Story = {
    parameters: { controls: { disable: true } },
    render: () =>
        renderVueStory(
            () =>
                h(
                    'div',
                    {
                        'data-testid': 'mobile-button-variants',
                        style: 'display:flex;flex-wrap:wrap;width:fit-content;gap:12px;padding:8px',
                    },
                    [
                        ...icons.map((icon) => h(KenneyMobileButton, { icon, label: icon })),
                        h(KenneyMobileButton, { label: 'Нажата', active: true }),
                        h(KenneyMobileButton, { label: 'Недоступна', disabled: true }),
                    ]
                ),
            {}
        ),
}
