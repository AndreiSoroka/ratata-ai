import type { ScenarioAbilityId, ScenarioStep } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h } from 'vue'

import ScenarioCombatStepFields from './ScenarioCombatStepFields.vue'
import { renderScenarioField } from './scenarioFieldStory'

interface Args {
    modelValue: Extract<ScenarioStep, { kind: 'cast' | 'attack' | 'follow' }>
    abilities: ScenarioAbilityId[]
    allowReactionTarget: boolean
}

const meta = {
    title: 'Entities/scenarios/ScenarioCombatStepFields',
    args: {
        modelValue: { id: 'cast', kind: 'cast', abilityId: 'spark', target: 'visible_enemy' },
        abilities: ['spark', 'barrier', 'pray_grave'],
        allowReactionTarget: false,
    },
    argTypes: {
        modelValue: { control: 'object' },
        abilities: { control: 'object' },
        allowReactionTarget: { control: 'boolean' },
    },
    render: ({ modelValue, abilities, allowReactionTarget }) =>
        renderScenarioField(modelValue, (step, update) =>
            h(ScenarioCombatStepFields, {
                modelValue: step,
                abilities,
                allowReactionTarget,
                'onUpdate:modelValue': update,
            })
        ),
} satisfies Meta<Args>

export default meta
type Story = StoryObj<Args>

export const Default: Story = {}
export const Attack: Story = { args: { modelValue: { id: 'attack', kind: 'attack' } } }
export const Follow: Story = {
    args: {
        modelValue: { id: 'follow', kind: 'follow', target: 'reaction_target' },
        allowReactionTarget: true,
    },
}
export const MissingAbility: Story = { args: { abilities: ['barrier'] } }
