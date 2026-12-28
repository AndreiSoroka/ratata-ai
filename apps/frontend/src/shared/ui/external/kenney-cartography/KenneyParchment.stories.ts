import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { defineComponent, h } from 'vue'

import { renderVueStory } from '@/shared/lib/storybook'

import KenneyParchment from './KenneyParchment.vue'
import { kenneyCartographySymbols } from './symbols'

type Args = { content: 'empty' | 'text' | 'symbol' }
const meta = {
    title: 'Shared/External/KenneyParchment',
    args: { content: 'text' },
    argTypes: {
        content: {
            control: 'select',
            options: ['empty', 'text', 'symbol'],
        },
    },
} satisfies Meta<Args>
export default meta

export const Default: StoryObj<Args> = {
    render: ({ content }) =>
        renderVueStory(
            defineComponent(
                () => () =>
                    h(
                        KenneyParchment,
                        {},
                        {
                            default: () =>
                                h(
                                    'div',
                                    { style: 'min-height:120px;padding:24px' },
                                    content === 'symbol'
                                        ? h('img', {
                                              src: kenneyCartographySymbols.compass.src,
                                              alt: 'Compass',
                                          })
                                        : content === 'empty'
                                          ? h('div', {
                                                style: 'height:40px;width:120px;background:var(--ui-cartography-water)',
                                            })
                                          : 'Бумага для атласа'
                                ),
                        }
                    )
            ),
            {}
        ),
}
