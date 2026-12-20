import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import { atlasFixture } from '../../../game/testing/cartographyFixtures'
import { characterFixture, worldFixture } from '../../../game/testing/characterFixture'
import GameplayOverlay from './GameplayOverlay.vue'
import NearbyInteraction from './NearbyInteraction.vue'

it('sends direct cartography without a substitute movement command', async () => {
    const { player, snapshot } = atlasFixture()
    player.path = [{ x: 0, y: 32 }]
    snapshot.cartography!.surveys = [{ id: 'flag', position: { x: 0, y: 20 } }]
    const wrapper = mount(NearbyInteraction, {
        props: { player, snapshot, characters: [], blocked: false },
    })
    try {
        wrapper.vm.openMenu('survey:flag')
        await flushPromises()
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'cartography', action: 'survey', mapId: 'sheet-1', pointId: 'flag' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('lets the server report missing paper when first using a viewpoint', () => {
    const { player, snapshot } = atlasFixture()
    player.inventory = []
    snapshot.cartography!.maps = []
    snapshot.cartography!.surveys = [{ id: 'flag', position: { x: 0, y: 20 } }]
    const wrapper = mount(NearbyInteraction, {
        props: { player, snapshot, characters: [], blocked: false },
    })
    try {
        wrapper.vm.openMenu('survey:flag')
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'cartography', action: 'survey', pointId: 'flag' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('uses a neutral release while opening the cartography sheet menu', async () => {
    const { player, snapshot } = atlasFixture()
    player.path = [{ x: 0, y: 32 }]
    player.inventory.push({ instanceId: 'paper', itemId: 'map_paper' })
    snapshot.cartography!.surveys = [{ id: 'flag', position: { x: 0, y: 20 } }]
    const wrapper = mount(NearbyInteraction, {
        props: { player, snapshot, characters: [], blocked: false },
    })
    try {
        wrapper.vm.openMenu('survey:flag')
        await flushPromises()
        expect(wrapper.emitted('command')).toEqual([[{ type: 'release_input' }]])
        expect(wrapper.findAll('[role="menuitem"]')).toHaveLength(2)
    } finally {
        wrapper.unmount()
    }
})

it('cancels a sketch on Escape without requiring a selected flag', () => {
    const player = characterFixture('self')
    const send = vi.fn<() => void>()
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            snapshot: {
                ...worldFixture([player]),
                professionAction: { kind: 'cartography', startedAt: 0, completesAt: 1000 },
            },
            characters: [player],
            blocked: false,
            game: {
                sendCommand: send,
                setCombatTarget: vi.fn<() => void>(),
                isInteractionVisible: () => true,
            } as never,
        },
        global: { stubs: { SpeechBubbles: true } },
    })
    try {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }))
        expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'cancel_control' })
    } finally {
        wrapper.unmount()
    }
})
