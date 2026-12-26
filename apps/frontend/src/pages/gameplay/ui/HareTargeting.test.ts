import { type ClientMessage, forwardShot, type ProjectilePath } from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import {
    bowEquipmentFixture,
    characterFixture,
    worldFixture,
} from '../../../game/testing/characterFixture'
import GameplayOverlay from './GameplayOverlay.vue'

function setup(player = characterFixture('hero')) {
    const hare = characterFixture('hare', {
        archetype: 'hare',
        creatureType: 'beast',
        faction: 'wildlife',
        controllerKind: 'mob1',
        relationship: 'friendly',
        position: { x: 96, y: 0 },
    })
    const characters = [player, hare]
    const send = vi.fn<(command: ClientMessage) => void>()
    const preview = vi.fn<(path: ProjectilePath | undefined) => void>()
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters,
            snapshot: worldFixture(characters),
            blocked: false,
            game: {
                sendCommand: send,
                setCombatTarget: vi.fn<() => void>(),
                setShotPreview: preview,
                isInteractionVisible: () => true,
            } as never,
        },
    })
    return { wrapper, send, preview, hare, player }
}

function press(code: string) {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }))
}

it('keeps hares out of enemy selection, but lets Tab start a deliberate hunt', async () => {
    const { wrapper, send, hare, player } = setup()
    try {
        press('KeyE')
        press('Digit1')
        expect(wrapper.vm.selectedId).toBeUndefined()
        expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'attack' })

        press('Tab')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(hare.id)
        send.mockClear()
        press('Digit1')
        press('Digit1')
        const action = { kind: 'attack', targetId: hare.id }
        expect(send.mock.calls).toEqual([
            [{ type: 'auto_action', action: { ...action, once: true } }],
            [{ type: 'auto_action', action }],
        ])
        await wrapper.setProps({ characters: [player] })
        expect(wrapper.vm.selectedId).toBeUndefined()
        expect(send).toHaveBeenLastCalledWith({ type: 'cancel_control' })
    } finally {
        wrapper.unmount()
    }
})

it('only aims shots at a manually selected hare and keeps the preview in sync', async () => {
    const { wrapper, send, preview, hare, player } = setup(
        characterFixture('ranger', {
            ...bowEquipmentFixture(),
            abilities: { known: ['shot'], cooldowns: {}, casting: null, barrier: null },
        })
    )
    try {
        await wrapper.setProps({ nearbyTargetKey: `character:${hare.id}` })
        expect(preview).toHaveBeenLastCalledWith(forwardShot(player.position, player.facing))
        press('Digit2')
        expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'use_ability', abilityId: 'shot' })

        expect(wrapper.vm.select(hare.id)).toBe(true)
        await wrapper.vm.$nextTick()
        expect(preview).toHaveBeenLastCalledWith(undefined)
        send.mockClear()
        press('Digit2')
        press('Digit2')
        const action = { kind: 'ability', abilityId: 'shot', targetId: hare.id }
        expect(send.mock.calls).toEqual([
            [{ type: 'auto_action', action: { ...action, once: true } }],
            [{ type: 'auto_action', action }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('cancels a repeat on an enemy instead of redirecting it when Tab selects a hare', async () => {
    const { wrapper, send, hare } = setup(
        characterFixture('hero', {
            control: {
                mode: 'action',
                targetId: 'wolf',
                action: { kind: 'attack', targetId: 'wolf' },
            },
        })
    )
    try {
        press('Tab')
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.selectedId).toBe(hare.id)
        expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'cancel_control' })
    } finally {
        wrapper.unmount()
    }
})

it.each([
    ['human', 'humanoid', true],
    ['human', 'undead', false],
    ['skeleton', 'undead', false],
] as const)(
    'checks the %s / %s hunter before aiming a fireball',
    async (archetype, creatureType, allowed) => {
        const { wrapper, send, hare } = setup(
            characterFixture('mage', {
                archetype,
                creatureType,
                abilities: { known: ['fireball'], cooldowns: {}, casting: null, barrier: null },
            })
        )
        try {
            expect(wrapper.vm.select(hare.id)).toBe(true)
            await wrapper.vm.$nextTick()
            send.mockClear()
            press('Digit2')
            expect(send).toHaveBeenCalledExactlyOnceWith({
                type: 'use_ability',
                abilityId: 'fireball',
                ...(allowed && { targetId: hare.id }),
            })
        } finally {
            wrapper.unmount()
        }
    }
)
