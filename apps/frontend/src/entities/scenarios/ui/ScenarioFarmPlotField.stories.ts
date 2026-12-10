import { FARM_PLOTS } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { h } from 'vue'

import type { ScenarioFarmPlot } from '../model/scenarioDestination'
import ScenarioFarmPlotField from './ScenarioFarmPlotField.vue'
import { renderScenarioField } from './scenarioFieldStory'

interface Args {
    plotId: string
    locationId: string
    plots: ScenarioFarmPlot[]
}

const plots = FARM_PLOTS.slice(0, 3).map(({ id, locationId, name, number }) => ({
    id,
    locationId,
    name,
    ...(number !== undefined && { number }),
}))

const meta = {
    title: 'Entities/scenarios/ScenarioFarmPlotField',
    args: { plotId: plots[0]!.id, locationId: plots[0]!.locationId, plots },
    argTypes: {
        plotId: { control: 'text' },
        locationId: { control: 'text' },
        plots: { control: 'object' },
    },
    render: ({ plots, ...selection }) =>
        renderScenarioField(selection, (current, update) =>
            h(ScenarioFarmPlotField, {
                ...current,
                plots,
                onChange: ({ id, locationId }) => update({ plotId: id, locationId }),
            })
        ),
} satisfies Meta<Args>

export default meta
type Story = StoryObj<Args>

export const Default: Story = {}
export const Unselected: Story = { args: { plotId: '', locationId: '' } }
export const MissingPlot: Story = { args: { plots: plots.slice(1) } }
