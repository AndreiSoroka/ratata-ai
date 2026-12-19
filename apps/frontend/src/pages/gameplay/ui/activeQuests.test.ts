import type { NpcQuestSnapshot } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { adventureFixture, characterFixture, worldFixture } from '@/game/testing/characterFixture'
import { guildQuestFixture, workRequestFixture } from '@/game/testing/questFixture'
import { questOfferFixture } from '@/game/testing/socialFixtures'

import { activeQuests } from '../model/activeQuests'
import CharacterQuests from './CharacterQuests.vue'

it('caps Bell progress at the required amount and preserves the actual bag count', () => {
    const adventure = adventureFixture()
    const snapshot = {
        ...worldFixture([]),
        adventure: {
            ...adventure,
            trophies: 6,
            quest: { ...adventure.quest, status: 'ready' as const },
        },
    }
    expect(activeQuests(snapshot)).toMatchObject([{ source: 'story', trophies: 3 }])
    expect(snapshot.adventure.trophies).toBe(6)
})

function npcQuest(status: NpcQuestSnapshot['status']): NpcQuestSnapshot {
    return {
        ...questOfferFixture(),
        instanceId: 'npc-contract-1',
        progress: [3],
        status,
        notice: null,
    }
}
it('lists accepted unfinished quests from all sources and removes completed, cancelled and merely offered jobs', () => {
    const world = worldFixture([])
    const snapshot = {
        ...world,
        adventure: {
            ...adventureFixture(),
            quest: { ...adventureFixture().quest, status: 'ready' as const },
        },
        party: {
            ...world.party!,
            activeJobs: [
                guildQuestFixture({ status: 'reward_missing' }),
                guildQuestFixture({ instanceId: 'guild-2' }),
            ],
        },
        social: { quests: [npcQuest('active')], questOffer: questOfferFixture() },
    }
    expect(activeQuests(snapshot).map((entry) => entry.source)).toEqual([
        'story',
        'guild',
        'guild',
        'npc',
    ])
    expect(
        activeQuests({
            ...snapshot,
            adventure: {
                ...snapshot.adventure,
                quest: { ...snapshot.adventure.quest, status: 'available' },
            },
            party: { ...snapshot.party, activeJobs: [guildQuestFixture({ status: 'completed' })] },
            social: { quests: [npcQuest('completed')], questOffer: questOfferFixture() },
        })
    ).toEqual([])
    expect(
        activeQuests({
            ...snapshot,
            adventure: undefined,
            party: {
                ...snapshot.party,
                activeJobs: [
                    guildQuestFixture({
                        workRequest: workRequestFixture({ stage: 'cancelled' }),
                    }),
                ],
            },
            social: { quests: [npcQuest('cancelled')] },
        })
    ).toEqual([])
})
it('marks a verified work request as awaiting Mira without asking for another report', () => {
    const player = characterFixture('self')
    const world = worldFixture([player])
    const job = guildQuestFixture({
        status: 'ready',
        workRequest: workRequestFixture({ stage: 'ready', proofAccepted: true }),
    })
    const snapshot = { ...world, party: { ...world.party!, activeJobs: [job] } }
    const view = mount(CharacterQuests, { props: { snapshot, player, characters: [] } })
    try {
        expect(view.get('.quest-list').text()).toContain('Мира подойдёт в городе')
        expect(view.get('.quest-detail').text()).toContain('Мира подойдёт в городе')
        expect(view.text()).not.toContain('попросите принять работу')
        expect(view.text()).not.toContain('Нужно дождаться')
        expect(view.text()).not.toContain('Готово к сдаче')
    } finally {
        view.unmount()
    }
})

it('reads details and allows abandonment without offering direct hand-in commands', async () => {
    const player = characterFixture('self')
    const snapshot = { ...worldFixture([player]), social: { quests: [npcQuest('ready')] } }
    const view = mount(CharacterQuests, { props: { snapshot, player, characters: [] } })
    try {
        expect(view.text()).toContain('Готово к сдаче')
        expect(view.text()).toContain('попросите принять работу')
        expect(view.findAll('button').some((button) => button.text() === 'Сдать')).toBe(false)
        await view.get('.quest-detail button').trigger('click')
        expect(view.emitted('command')).toEqual([
            [{ type: 'npc_quest_abandon', instanceId: 'npc-contract-1' }],
        ])
        await view.setProps({ snapshot: { ...snapshot, social: { quests: [] } } })
        expect(view.text()).toBe('Активных квестов нет.')
    } finally {
        view.unmount()
    }
})
