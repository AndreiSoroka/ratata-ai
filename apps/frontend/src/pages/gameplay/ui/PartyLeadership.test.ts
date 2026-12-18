import type { PartySnapshot } from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { characterFixture, worldFixture } from '@/game/testing/characterFixture'

import GameWindows from './GameWindows.vue'

function mountParty() {
    const player = characterFixture('leader')
    const members = ['leader', 'friend'].map((id, index) => ({
        id,
        nickname: id === 'friend' ? 'Путник' : 'Вера',
        alive: true,
        hpPercent: 100,
        online: true,
        locationId: `map-2-${index}`,
    }))
    const party: PartySnapshot = {
        leaderId: player.id,
        partyId: 'original',
        members,
        invitations: [],
        activeJobs: [],
        jobs: [],
        notice: null,
    }
    const snapshot = { ...worldFixture([player]), party }
    const wrapper = mount(GameWindows, {
        attachTo: document.body,
        props: {
            menuOpen: false,
            characterOpen: false,
            characterTab: 'stats',
            player,
            snapshot,
            characters: [player],
            connected: true,
            defeated: false,
            abandoning: false,
        },
        global: { stubs: { SocialPanels: true, DeathOverlay: true } },
    })
    return { wrapper, snapshot, party }
}

it('asks the current leader to confirm a remote member by name before sending one command', async () => {
    const { wrapper } = mountParty()
    try {
        wrapper.vm.requestTransfer('friend')
        await flushPromises()
        expect(wrapper.vm.hasOpenWindow).toBe(true)
        const dialog = wrapper.get('[role="dialog"]')
        expect(dialog.text()).toContain('«Путник»')
        expect(wrapper.emitted('command')).toBeUndefined()
        await dialog.trigger('keydown', { code: 'Escape' })
        expect(wrapper.vm.hasOpenWindow).toBe(false)
        expect(wrapper.emitted('command')).toBeUndefined()
        wrapper.vm.requestTransfer('friend')
        await flushPromises()
        const confirm = wrapper.get<HTMLButtonElement>('.transfer-actions .ui-button--success')
        confirm.element.focus()
        await confirm.trigger('keydown', { code: 'Enter', repeat: true })
        expect(wrapper.emitted('command')).toBeUndefined()
        await confirm.trigger('keydown', { code: 'Enter' })
        expect(wrapper.vm.hasOpenWindow).toBe(false)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'party_transfer_leadership', partyId: 'original', targetId: 'friend' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it.each(['changed party', 'lost leadership', 'target left', 'target died', 'disconnected'])(
    'discards the pending confirmation after %s without reopening it on the next snapshot',
    async (reason) => {
        const { wrapper, snapshot, party } = mountParty()
        try {
            wrapper.vm.requestTransfer('friend')
            await flushPromises()
            expect(wrapper.vm.hasOpenWindow).toBe(true)
            const next = structuredClone(party)
            if (reason === 'changed party') next.partyId = 'another'
            if (reason === 'lost leadership') next.leaderId = 'friend'
            if (reason === 'target left') next.members.pop()
            if (reason === 'target died') next.members[1]!.alive = false
            await wrapper.setProps({
                snapshot: { ...snapshot, party: next },
                connected: reason !== 'disconnected',
            })
            expect(wrapper.vm.hasOpenWindow).toBe(false)
            await wrapper.setProps({ snapshot, connected: true })
            expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
            expect(wrapper.emitted('command')).toBeUndefined()
        } finally {
            wrapper.unmount()
        }
    }
)
