import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import { characterFixture, worldFixture } from '@/game/testing/characterFixture'

import { stickAxis } from '../model/touchStick'
import GameplayOverlay from './GameplayOverlay.vue'

it('ignores thumb jitter and snaps to cardinal directions or diagonals', () => {
    expect(stickAxis({ x: 7, y: 1 }, false)).toEqual({ x: 0, y: 0 })
    expect(stickAxis({ x: 7, y: 1 }, true)).toEqual({ x: 1, y: 0 })
    expect(stickAxis({ x: 3, y: -3 }, true)).toEqual({ x: 0, y: 0 })
    expect(stickAxis({ x: -18, y: -23 }, true)).toEqual({ x: -1, y: -1 })
    expect(stickAxis({ x: -5, y: 16 }, true)).toEqual({ x: 0, y: 1 })
})

it('targets, attacks, interacts and clears selection through the existing world controls', async () => {
    const player = characterFixture('hero')
    const enemy = characterFixture('enemy', {
        faction: 'monsters',
        relationship: 'hostile',
        position: { x: 20, y: 0 },
    })
    const characters = [player, enemy]
    const sendCommand = vi.fn<() => void>()
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters,
            snapshot: worldFixture(characters),
            blocked: false,
            touchControls: true,
            game: {
                sendCommand,
                setCombatTarget: vi.fn<() => void>(),
                isInteractionVisible: () => true,
            } as never,
        },
        global: { stubs: { SpeechBubbles: true } },
    })
    try {
        expect(wrapper.find('.target-help').exists()).toBe(false)
        expect(wrapper.find('.touch-interact').exists()).toBe(false)
        await wrapper.get('.touch-hostile').trigger('click')
        expect(wrapper.vm.selectedId).toBe(enemy.id)
        await wrapper.get('.touch-primary').trigger('click')
        expect(sendCommand).toHaveBeenLastCalledWith({
            type: 'auto_action',
            action: { kind: 'attack', targetId: enemy.id, once: true },
        })
        await wrapper.get('.touch-cancel').trigger('click')
        expect(wrapper.vm.selectedId).toBeUndefined()
        await wrapper.setProps({ interactionPrompt: 'Open' })
        await wrapper.get('.touch-interact').trigger('click')
        expect(wrapper.emitted('requestInteract')).toHaveLength(1)
        await wrapper.setProps({ blocked: true })
        expect(wrapper.find('.touch-controls').exists()).toBe(false)
        await wrapper.setProps({ blocked: false, player: { ...player, alive: false } })
        expect(wrapper.find('.touch-controls').exists()).toBe(false)
        await wrapper.setProps({
            player: { ...player, cooldowns: { ...player.cooldowns, stunMsLeft: 1 } },
        })
        expect(wrapper.find('.touch-stick').exists()).toBe(true)
        expect(wrapper.findAll('.touch-controls button:enabled')).toHaveLength(0)
    } finally {
        wrapper.unmount()
    }
})
