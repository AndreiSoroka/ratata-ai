import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { adventureFixture } from '@/game/testing/characterFixture'
import { renderVueStory } from '@/shared/lib/storybook'

import CharacterCrafting from './CharacterCrafting.vue'

type Args = InstanceType<typeof CharacterCrafting>['$props']
const base = adventureFixture()
const adventure: Args['adventure'] = {
    ...base,
    materials: { ...base.materials, fiber: 3 },
    recipes: [{ id: 'boots', itemId: 'boots', label: 'Сплести сапоги', cost: { fiber: 3 } }],
}
const inventory: Args['inventory'] = [
    { itemId: 'fiber', instanceId: 'fiber-1' },
    { itemId: 'fiber', instanceId: 'fiber-2' },
    { itemId: 'fiber', instanceId: 'fiber-3' },
]
const meta = {
    title: 'Pages/Gameplay/CharacterCrafting',
    args: { adventure, alive: true, inventory },
    argTypes: {
        adventure: { control: 'object' },
        alive: { control: 'boolean' },
        inventory: { control: 'object' },
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {
    render: (args) => renderVueStory(CharacterCrafting, args),
}
export const MissingMaterials: Story = {
    ...Default,
    args: { inventory: [...inventory.slice(0, 2), { ...inventory[2]!, spendableQuantity: 0 }] },
}
export const Unavailable: Story = { ...Default, args: { alive: false } }
