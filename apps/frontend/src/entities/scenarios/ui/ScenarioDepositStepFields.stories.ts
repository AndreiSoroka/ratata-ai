import { CENTER_LOCATION_ID, ironMineProducts, type ScenarioStep } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h } from 'vue'

import type { ScenarioVisibleTarget } from '../model/scenarioDestination'
import ScenarioDepositStepFields from './ScenarioDepositStepFields.vue'
import { renderScenarioField } from './scenarioFieldStory'

interface Args {
    modelValue: Extract<ScenarioStep, { kind: 'deposit' }>
    targets: ScenarioVisibleTarget[]
}

const meta = {
    title: 'Entities/scenarios/ScenarioDepositStepFields',
    args: {
        modelValue: {
            id: 'unload',
            kind: 'deposit',
            mode: 'acquired',
            itemIds: [...ironMineProducts],
            chestId: 'storage',
            locationId: CENTER_LOCATION_ID,
        },
        targets: [{ id: 'storage', kind: 'chest', label: 'Склад', locationId: CENTER_LOCATION_ID }],
    },
    argTypes: {
        modelValue: { control: 'object' },
        targets: { control: 'object' },
    },
    render: ({ modelValue, targets }) =>
        renderScenarioField(modelValue, (step, update) =>
            h(ScenarioDepositStepFields, {
                modelValue: step,
                targets,
                'onUpdate:modelValue': update,
            })
        ),
} satisfies Meta<Args>

export default meta
type Story = StoryObj<Args>

export const Default: Story = {}
export const AllItems: Story = {
    args: { modelValue: { id: 'unload', kind: 'deposit', mode: 'all', itemIds: [] } },
}
export const MissingChest: Story = { args: { targets: [] } }
