import {
    type GuildQuestSnapshot,
    guildQuestText,
    workerQuestMessages,
    type WorkRequestSnapshot,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'

import { setGameLocale } from '@/shared/lib/i18n'

import GuildQuestCard from './GuildQuestCard.vue'

const job: GuildQuestSnapshot = {
    id: 'work-request',
    instanceId: 'contract-1',
    title: 'Рабочее поручение',
    description: 'Принесите трофей распорядителю.',
    goal: 1,
    rewardGold: 30,
    rewardMode: 'party_equal',
    progress: 0,
    status: 'active',
    participants: [],
    workRequest: {
        id: 'work-request',
        cityId: 'map-2-2',
        clerkId: 'npc_friendly_girl_1',
        workerId: 'npc_farmer_1',
        workerName: 'Фермер Агафья',
        locationId: 'map-1-2',
        locationName: 'Западные поля',
        enemyName: 'Скелет',
        requiredTrophyItemId: 'bone',
        proofAccepted: false,
        stage: 'waiting',
        reason: null,
    },
}

afterEach(() => {
    setGameLocale('ru')
    localStorage.removeItem('ratata.locale')
})

const hunt: GuildQuestSnapshot = {
    ...guildQuestText('slimeHunt'),
    id: 'slime_hunt',
    instanceId: 'contract-2',
    requiredItemId: 'slime_heart',
    goal: 3,
    progress: 0,
    status: 'active',
    rewardGold: 30,
    rewardMode: 'party_equal',
    participants: [{ id: 'self', nickname: 'Даг', contribution: 0, eligible: true }],
}

it.each([
    [
        'ru',
        'Слизневое сердце × 3',
        'Принесите Мире три слизневых сердца',
        'через обмен',
        'Попросите Миру',
    ],
    ['en', 'Slime heart × 3', 'Bring Mira three slime hearts', 'Trade your trophies', 'Ask Mira'],
] as const)(
    'shows server trophy counts and turn-in guidance in %s',
    async (locale, trophy, terms, member, leader) => {
        setGameLocale(locale)
        const card = mount(GuildQuestCard, {
            props: { job: hunt, playerId: 'self', leaderId: 'other' },
        })
        try {
            expect(card.text()).toContain(terms)
            expect(card.get('li').text()).toBe(trophy)
            expect(card.get('li img').attributes('src')).toBeTruthy()
            expect(card.find('.guild-contributions').exists()).toBe(false)
            const progress = card.get('[role="progressbar"]')
            expect(progress.attributes('aria-valuenow')).toBe('0')
            expect(progress.attributes('aria-valuemax')).toBe('3')
            expect(card.text()).toContain(member)
            await card.setProps({ leaderId: 'self', job: { ...hunt, progress: 2 } })
            expect(progress.attributes('aria-valuenow')).toBe('2')
            expect(card.text()).toContain(leader)
            await card.setProps({ job: { ...hunt, progress: 3, status: 'ready' } })
            expect(progress.attributes('aria-valuenow')).toBe('3')
            await card.setProps({ job: hunt })
            expect(progress.attributes('aria-valuenow')).toBe('0')
            expect(card.emitted('abandon')).toBeUndefined()
        } finally {
            card.unmount()
        }
    }
)

it('retains exploration contributions for a contract without delivery requirements', () => {
    const card = mount(GuildQuestCard, {
        props: {
            job: {
                ...guildQuestText('frontier'),
                id: 'survey_frontier',
                instanceId: 'survey-1',
                goal: 3,
                progress: 1,
                status: 'active',
                rewardGold: 35,
                rewardMode: 'party_equal',
                participants: [{ id: 'self', nickname: 'Даг', contribution: 1, eligible: true }],
            },
        },
    })
    try {
        expect(card.get('.guild-contributions').text()).toContain('1 · вклад в цель')
        expect(card.text()).toContain('Исследовано разных земель')
        expect(card.find('.quest-card-items').exists()).toBe(false)
    } finally {
        card.unmount()
    }
})

it.each([
    ['ru', 'Кость × 1', 'Подойдёт трофей, найденный раньше.'],
    ['en', 'Bone × 1', 'A trophy found earlier counts.'],
] as const)('shows only the required trophy in %s', (locale, trophy, hiddenHint) => {
    setGameLocale(locale)
    const card = mount(GuildQuestCard, { props: { job } })
    try {
        expect(card.get('li').text()).toBe(trophy)
        expect(card.text()).not.toContain(hiddenHint)
    } finally {
        card.unmount()
    }
})

it.each([
    ['ru', 'Волк', 'Волчий клык × 1', 'мешает Волк'],
    ['en', 'Wolf', 'Wolf fang × 1', 'because of a wolf'],
] as const)(
    'shows the wolf and its fang in the worker contract in %s',
    (locale, enemy, trophy, reason) => {
        setGameLocale(locale)
        const workRequest: WorkRequestSnapshot = {
            ...job.workRequest!,
            enemyName: 'Волк',
            requiredTrophyItemId: 'wolf_fang',
        }
        const card = mount(GuildQuestCard, {
            props: { job: { ...job, ...workerQuestMessages(workRequest, 'guild'), workRequest } },
        })
        try {
            expect(card.findAll('dd').map((field) => field.text())).toContain(enemy)
            expect(card.text()).toContain(reason)
            expect(card.get('li').text()).toBe(trophy)
            expect(card.get('li img').attributes('src')).toBe('/game/assets/items/wolf_fang.svg')
        } finally {
            card.unmount()
        }
    }
)

it.each([
    ['ru', 'Где замечен враг', 'Северные предместья', 'Северная застава'],
    ['en', 'Where the enemy was spotted', 'Northern Outskirts', 'Northern Outpost'],
] as const)('shows both the sighting and the mine in %s', (locale, label, danger, mine) => {
    setGameLocale(locale)
    const card = mount(GuildQuestCard, {
        props: {
            job: {
                ...job,
                workRequest: {
                    ...job.workRequest!,
                    locationId: 'map-2-0',
                    locationName: 'Северная застава',
                    dangerLocationId: 'map-2-1',
                },
            },
        },
    })
    try {
        const row = card.findAll('dt').find((term) => term.text() === label)
        expect(row?.element.nextElementSibling?.textContent?.trim()).toBe(danger)
        expect(card.text()).toContain(mine)
    } finally {
        card.unmount()
    }
})
