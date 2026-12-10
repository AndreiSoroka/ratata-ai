import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h, ref } from 'vue'

import { renderVueStory } from '@/shared/lib/storybook'

import UiFieldFrame from './UiFieldFrame.vue'
import UiInput from './UiInput.vue'

interface StoryArgs {
    framed: boolean
    focusRing: boolean
    borderWidth?: number
    default: 'empty' | 'text' | 'input'
}

const meta = {
    title: 'Shared/Common/UiFieldFrame',
    args: { framed: true, focusRing: false, default: 'text' },
    argTypes: {
        framed: { control: 'boolean' },
        focusRing: { control: 'boolean' },
        borderWidth: { control: { type: 'number', min: 1 } },
        default: {
            name: 'Содержимое слота',
            control: {
                type: 'select',
                labels: { empty: 'Пустой div с фоном', text: 'Текст', input: 'Поле ввода' },
            },
            options: ['empty', 'text', 'input'],
        },
    },
    render({ borderWidth, default: content, framed, focusRing }) {
        const host = renderVueStory(
            {
                setup() {
                    const draft = ref('Встретимся у северных ворот.')
                    return () =>
                        h(
                            UiFieldFrame,
                            { borderWidth, framed, focusRing },
                            {
                                default: () =>
                                    content === 'empty'
                                        ? h('div', {
                                              style: { minHeight: '36px', background: '#8b4865' },
                                          })
                                        : content === 'text'
                                          ? 'Новая реплика'
                                          : h(UiInput, {
                                                modelValue: draft.value,
                                                'aria-label': 'Сообщение',
                                                focusRing: !focusRing,
                                                framed: false,
                                                maxLength: 400,
                                                'onUpdate:modelValue': (value: unknown) =>
                                                    (draft.value = String(value)),
                                            }),
                            }
                        )
                },
            },
            {},
            { background: 'var(--vt-c-black-soft)' }
        )
        host.style.maxWidth = '418px'
        host.style.minHeight = '0'
        return host
    },
} satisfies Meta<StoryArgs>

export default meta
type Story = StoryObj<StoryArgs>

export const Default: Story = {}

export const WithInput: Story = { args: { default: 'input', focusRing: true, borderWidth: 4 } }

export const Unframed: Story = { args: { default: 'input', framed: false } }
