import { guildQuestText, type QuestBoardSnapshot } from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'

import { bellQuestTerms } from '@/game/testing/questFixture'
import { renderVueStory } from '@/shared/lib/storybook'

import QuestBoardWindow from './QuestBoardWindow.vue'

const board: QuestBoardSnapshot = {
    objectId: 'quest-board',
    entries: [
        {
            id: 'slime_hunt',
            revision: 1,
            source: 'guild',
            ...guildQuestText('slimeHunt'),
            requiredItems: [{ itemId: 'slime_heart', quantity: 3 }],
            rewardGold: 30,
            status: 'available',
        },
        {
            id: 'skeleton_hunt',
            revision: 1,
            source: 'guild',
            ...guildQuestText('skeletonHunt'),
            requiredItems: [{ itemId: 'bone', quantity: 2 }],
            rewardGold: 40,
            status: 'active',
        },
        {
            ...bellQuestTerms,
            revision: 1,
            source: 'story',
            requiredItems: [{ itemId: 'slime_heart', quantity: 3 }],
            status: 'available',
        },
        {
            id: 'road',
            revision: 2,
            source: 'worker',
            title: 'Очистить лесную дорогу',
            description: 'Лесоруб ждёт возвращения к работе.',
            rewardGold: 6,
            status: 'ready',
        },
    ],
}
type Args = { board: QuestBoardSnapshot }
const meta = {
    title: 'Pages/gameplay/QuestBoardWindow',
    parameters: { backgrounds: { disable: false } },
    args: { board },
    render(args) {
        const host = renderVueStory(QuestBoardWindow, { ...args })
        host.style.minHeight = '100dvh'
        return host
    },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Default: Story = {}
export const Empty: Story = { args: { board: { ...board, entries: [] } } }
