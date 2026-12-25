import {
    type GuildQuestSnapshot,
    guildQuestText,
    workerQuestMessages,
    type WorkRequestSnapshot,
} from '@my-game-ratata/contracts'
import type { Meta, StoryObj } from '@storybook/web-components-vite'
import { fn } from 'storybook/test'

import { renderVueStory } from '@/shared/lib/storybook'

import GuildQuestCard from './GuildQuestCard.vue'

interface StoryArgs {
    job: GuildQuestSnapshot
    playerId: string
    leaderId: string | null
    canAbandon: boolean
    onAbandon: (instanceId: string) => void
}

const shared = {
    instanceId: 'guild-contract-1',
    rewardGold: 30,
    rewardMode: 'party_equal',
} as const

const contract: GuildQuestSnapshot = {
    ...shared,
    id: 'slime_hunt',
    ...guildQuestText('slimeHunt'),
    requiredItemId: 'slime_heart',
    goal: 3,
    progress: 3,
    status: 'ready',
    participants: [
        { id: 'self', nickname: 'Даг', contribution: 0, eligible: true },
        { id: 'late', nickname: 'Фандю', contribution: 0, eligible: true },
    ],
}

const workRequest: WorkRequestSnapshot = {
    id: 'work-request-1',
    cityId: 'map-2-2',
    clerkId: 'npc_friendly_girl_1',
    workerId: 'npc_farmer_1',
    workerName: 'Фермер Агафья',
    locationId: 'map-2-1',
    locationName: 'Северные предместья',
    enemyName: 'Скелет',
    requiredTrophyItemId: 'bone',
    proofAccepted: false,
    stage: 'waiting',
    reason: null,
}

const workerContract: GuildQuestSnapshot = {
    ...shared,
    id: workRequest.id,
    title: 'Помочь фермеру вернуться к работе',
    description: 'На ферме появились скелеты. Агафья ждёт помощи у распорядителя.',
    goal: 1,
    progress: 0,
    status: 'active',
    participants: [],
    workRequest,
}

const meta = {
    title: 'Entities/quests/GuildQuestCard',
    args: {
        job: contract,
        playerId: 'self',
        leaderId: 'self',
        canAbandon: true,
        onAbandon: fn().mockName('abandon'),
    },
    argTypes: {
        job: { control: 'object' },
        playerId: { control: 'text' },
        leaderId: { control: 'text' },
        canAbandon: { control: 'boolean' },
        onAbandon: { control: false },
    },
    render(args) {
        const host = renderVueStory(GuildQuestCard, { ...args })
        host.style.minHeight = '0'
        host.style.maxWidth = '540px'
        return host
    },
} satisfies Meta<StoryArgs>

export default meta
type Story = StoryObj<StoryArgs>

export const Default: Story = {}

export const PartyMember: Story = {
    args: {
        job: { ...contract, progress: 2, status: 'active' },
        leaderId: 'late',
        canAbandon: false,
    },
}

export const SkeletonHunt: Story = {
    args: {
        job: {
            ...shared,
            id: 'skeleton_hunt',
            ...guildQuestText('skeletonHunt'),
            requiredItemId: 'bone',
            goal: 2,
            rewardGold: 40,
            progress: 0,
            status: 'active',
            participants: [],
        },
        leaderId: null,
    },
}

export const AwaitingProof: Story = { args: { job: workerContract } }

const wolfRequest: WorkRequestSnapshot = {
    ...workRequest,
    enemyName: 'Волк',
    requiredTrophyItemId: 'wolf_fang',
}

export const WolfSighting: Story = {
    args: {
        job: {
            ...workerContract,
            ...workerQuestMessages(wolfRequest, 'guild'),
            workRequest: wolfRequest,
        },
    },
}

export const Verified: Story = {
    args: {
        job: {
            ...workerContract,
            status: 'ready',
            progress: 1,
            description: 'Агафья вернулась с поля и доложила о проверке.',
            workRequest: { ...workRequest, stage: 'ready', proofAccepted: true },
        },
    },
}

const blockedOreRoute: WorkRequestSnapshot = {
    ...workRequest,
    workerId: 'npc_miner_1',
    workerName: 'Каменщик Гордей',
    locationId: 'map-2-0',
    locationName: 'Северная застава',
    dangerLocationId: 'map-2-1',
}

export const BlockedOreRoute: Story = {
    args: {
        job: {
            ...workerContract,
            ...workerQuestMessages(blockedOreRoute, 'guild'),
            workRequest: blockedOreRoute,
        },
    },
}

export const TrialBlocked: Story = {
    args: {
        job: {
            ...workerContract,
            description: 'Работник проверяет возможность безопасно работать.',
            workRequest: {
                ...workRequest,
                stage: 'working',
                proofAccepted: true,
                reason: 'Пшеница ещё растёт. Работник дождётся настоящего урожая.',
            },
        },
    },
}

export const SharedReward: Story = {
    args: {
        job: {
            ...contract,
            status: 'completed',
            rewardShares: [
                { characterId: 'self', gold: 15 },
                { characterId: 'late', gold: 15 },
            ],
            rewardItems: [{ instanceId: 'guild-reward-food', itemId: 'food' }],
        },
    },
}
