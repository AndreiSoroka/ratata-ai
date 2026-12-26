import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import { gameLocale, setGameLocale } from '@/shared/lib/i18n'

import {
    adventureFixture,
    characterFixture,
    worldFixture,
} from '../../../game/testing/characterFixture'
import GameplayOverlay from './GameplayOverlay.vue'

it('updates the visible keyboard guide when the interface language changes', async () => {
    const previousLocale = gameLocale.value
    const player = characterFixture('self')
    setGameLocale('ru')
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters: [player],
            snapshot: worldFixture([player]),
            blocked: false,
        },
        global: { stubs: { SpeechBubbles: true } },
    })
    try {
        expect(wrapper.get('.target-help').text()).toContain('Tab союзники и объекты')
        const shortcuts = () =>
            wrapper
                .findAll('.target-help [data-input-icon]')
                .map((key) => key.attributes('data-input-icon'))
        const controls = ['Q', 'Tab', 'E', 'Shift', 'Tab', 'E', 'F']
        expect(shortcuts()).toEqual(controls)
        setGameLocale('en')
        await wrapper.vm.$nextTick()
        expect(wrapper.get('.target-help').text()).toBe(
            'Q self · Tab allies and objects · E enemies · Shift+Tab/E reverse · F interact'
        )
        expect(shortcuts()).toEqual(controls)
        await wrapper.setProps({ interactionPrompt: 'F · Talk to Tab' })
        expect(shortcuts()).toEqual(['F'])
        expect(wrapper.get('.nearby-prompt').text()).toBe('F · Talk to Tab')
    } finally {
        wrapper.unmount()
        setGameLocale(previousLocale)
    }
})

it('refreshes the selected building entrance label on the map when switching language', async () => {
    const previousLocale = gameLocale.value
    const player = characterFixture('self', { position: { x: 16, y: 48 } })
    const setCombatTarget = vi.fn<(target: unknown) => void>()
    const key = 'world:chapel-door'
    setGameLocale('ru')
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters: [player],
            snapshot: {
                ...worldFixture([player]),
                adventure: {
                    ...adventureFixture(),
                    worldObjects: [
                        {
                            id: 'chapel-door',
                            kind: 'door',
                            name: 'Часовня памяти',
                            nameMessage: { key: 'authored.sign.chapel.name' },
                            position: { x: 32, y: 32 },
                            bounds: { x: 24, y: 24, width: 16, height: 16 },
                            depleted: false,
                            door: { state: 'open' },
                        },
                    ],
                },
            },
            blocked: false,
            game: { sendCommand: vi.fn<() => void>(), setCombatTarget } as never,
        },
        global: { stubs: { SpeechBubbles: true } },
    })
    try {
        expect(wrapper.vm.selectKey(key)).toBe(true)
        await wrapper.vm.$nextTick()
        expect(setCombatTarget).toHaveBeenLastCalledWith(
            expect.objectContaining({ key, kind: 'object', name: 'Часовня памяти' })
        )

        setGameLocale('en')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedKey).toBe(key)
        expect(setCombatTarget).toHaveBeenLastCalledWith(
            expect.objectContaining({ key, kind: 'object', name: 'Chapel of Memory' })
        )
    } finally {
        wrapper.unmount()
        setGameLocale(previousLocale)
    }
})
