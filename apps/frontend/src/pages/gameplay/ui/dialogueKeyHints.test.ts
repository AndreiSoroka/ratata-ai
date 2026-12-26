import { type AdventureDialogue as Dialogue, worldMapLabelKey } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'

import { adventureFixture } from '@/game/testing/characterFixture'
import { setGameLocale, tGame, tLocalized } from '@/shared/lib/i18n'

import AdventureDialogue from './AdventureDialogue.vue'

const dialogue: Dialogue = {
    npcId: 'merchant',
    npcName: 'Tab',
    title: 'Разговор',
    text: 'Добро пожаловать.',
    canTrade: false,
    choices: [{ id: 'leave', label: 'PageUp / PageDown' }],
}

afterEach(() => setGameLocale('ru'))

it.each(['ru', 'en'] as const)('shows dialogue shortcuts only in the %s reading hint', (locale) => {
    setGameLocale(locale)
    const view = mount(AdventureDialogue, {
        props: { adventure: { ...adventureFixture(), dialogue }, characters: [] },
    })
    try {
        expect(view.get('.dialogue-panel__hint').text()).toBe(
            tGame('game.conversation.pageupPagedownReadTabSelect')
        )
        expect(
            view.findAll('[data-input-icon]').map((icon) => icon.attributes('data-input-icon'))
        ).toEqual(['PageUp', 'PageDown', 'Tab'])
        expect(view.get('h2').text()).toBe('Tab')
        expect(view.get('[data-dialogue-action]').text()).toBe('PageUp / PageDown')
    } finally {
        view.unmount()
    }
})

it('marks shortcuts on the experience stone sign and leaves ordinary sign text alone', async () => {
    const textMessage = { key: worldMapLabelKey('debugMastery.text') }
    const sign = { ...dialogue, kind: 'sign' as const, text: 'Tab и F' }
    const view = mount(AdventureDialogue, {
        props: {
            adventure: { ...adventureFixture(), dialogue: { ...sign, textMessage } },
            characters: [],
        },
    })
    try {
        expect(view.get('.dialogue-panel__text').text()).toBe(tLocalized(textMessage))
        expect(
            view.findAll('[data-input-icon]').map((icon) => icon.attributes('data-input-icon'))
        ).toEqual(['Tab', 'F'])
        await view.setProps({ adventure: { ...adventureFixture(), dialogue: sign } })
        expect(view.get('.dialogue-panel__text').text()).toBe(sign.text)
        expect(view.find('[data-input-icon]').exists()).toBe(false)
    } finally {
        view.unmount()
    }
})
