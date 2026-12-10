import type { ScenarioStep } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h } from 'vue'

import type { ScenarioVisibleTarget } from '../model/scenarioDestination'
import ScenarioCartStepFields from './ScenarioCartStepFields.vue'
import { renderScenarioField } from './scenarioFieldStory'

interface Args {
    modelValue: Extract<ScenarioStep, { kind: 'cart' }>
    targets: ScenarioVisibleTarget[]
}

const meta = {
    title: 'Entities/scenarios/ScenarioCartStepFields',
    args: {
        modelValue: { id: 'hitch', kind: 'cart', action: 'attach', cartId: 'market-cart' },
        targets: [
            { kind: 'cart', id: 'market-cart', label: 'Тележка у рынка' },
            { kind: 'cart', id: 'farm-cart', label: 'Тележка у амбара' },
        ],
    },
    argTypes: {
        modelValue: { control: 'object' },
        targets: { control: 'object' },
    },
    render: ({ modelValue, targets }) =>
        renderScenarioField(modelValue, (step, update) =>
            h(ScenarioCartStepFields, { modelValue: step, targets, 'onUpdate:modelValue': update })
        ),
} satisfies Meta<Args>

export default meta
type Story = StoryObj<Args>

export const Default: Story = {}
export const Detach: Story = {
    args: { modelValue: { id: 'unhitch', kind: 'cart', action: 'detach' } },
}
export const MissingCart: Story = { args: { targets: [] } }
