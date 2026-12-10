import { cityPlots, editableCityBlueprint, type PlotBlueprint } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { renderVueStory } from '@/shared/lib/storybook'

import { hut } from '../model/plotEditor'
import PlotEditor from './PlotEditor.vue'

type Args = InstanceType<typeof PlotEditor>['$props']
const meta = {
    title: 'Pages/Gameplay/PlotEditor',
    args: { initial: hut(), plannerLevel: 0 },
    argTypes: {
        initial: { control: 'object' },
        plannerLevel: { control: { type: 'range', min: 0, max: 5 } },
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>
export const Default: Story = { render: (args) => renderVueStory(PlotEditor, args) }
const yard: PlotBlueprint = {
    version: 1,
    name: 'Огород',
    width: 6,
    height: 6,
    pieces: [
        { kind: 'farm', x: 0, y: 0, id: 'garden' },
        { kind: 'barrel', x: 4, y: 1, id: 'barrel' },
        { kind: 'chest', x: 4, y: 3, id: 'box' },
        { kind: 'sign', x: 1, y: 4, id: 'sign', text: 'Ключ от огорода у деда.' },
    ],
}
export const Yard: Story = { ...Default, args: { initial: yard } }
const chapel = editableCityBlueprint(cityPlots.find(({ key }) => key === 'chapel')!)
export const Chapel: Story = { ...Default, args: { initial: chapel, plannerLevel: 5 } }
export const WaitingForLevel: Story = {
    ...Default,
    args: { initial: { ...hut(), width: 8 }, plannerLevel: 0 },
}
