import {
    type CharacterSnapshot,
    type ClientMessage,
    type TrackedActionMessage,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, onTestFinished, vi } from 'vitest'

import { characterFixture, worldFixture } from '@/game/testing/characterFixture'

import GameplayOverlay from './GameplayOverlay.vue'

export function holdStick(overrides: Partial<CharacterSnapshot> = {}) {
    const player = characterFixture('hero', overrides)
    const enemy = characterFixture('enemy', {
        faction: 'monsters',
        relationship: 'hostile',
        position: { x: 20, y: 0 },
    })
    const sendCommand = vi.fn<(command: ClientMessage) => void>()
    let receipt: string | null = null
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters: [player, enemy],
            snapshot: worldFixture([player, enemy]),
            blocked: false,
            touchControls: true,
            game: {
                sendCommand(message: ClientMessage | TrackedActionMessage) {
                    if (!('actionReceiptId' in message)) return sendCommand(message)
                    const { actionReceiptId, ...command } = message
                    expect(actionReceiptId).toMatch(/^[a-f0-9]{32}$/)
                    receipt = actionReceiptId
                    sendCommand(command)
                },
                setCombatTarget: vi.fn<() => void>(),
                isInteractionVisible: () => true,
            } as never,
        },
    })
    onTestFinished(() => wrapper.unmount())
    const stick = wrapper.get('.touch-stick').element
    // jsdom supplies pointer events but no layout or pointer capture.
    const captured = new Set<number>()
    Object.assign(stick, {
        getBoundingClientRect: () => new DOMRect(0, 0, 100, 100),
        setPointerCapture: (id: number) => captured.add(id),
        hasPointerCapture: (id: number) => captured.has(id),
        releasePointerCapture: (id: number) => captured.delete(id),
    })
    function point(type: string, clientX = 50, clientY = 50) {
        stick.dispatchEvent(
            new PointerEvent(type, { pointerType: 'touch', pointerId: 7, clientX, clientY })
        )
    }
    function stun(stunMsLeft: number) {
        return wrapper.setProps({
            player: { ...player, cooldowns: { ...player.cooldowns, stunMsLeft } },
        })
    }
    function observe(
        time: number,
        patch: Partial<CharacterSnapshot> = {},
        actionReceiptId = receipt
    ) {
        const actor = { ...player, ...patch }
        return wrapper.setProps({
            player: actor,
            characters: [actor, enemy],
            snapshot: {
                ...worldFixture([actor, enemy], time),
                ...(actionReceiptId && { actionReceiptId }),
            },
        })
    }
    point('pointerdown')
    point('pointermove', 20, 50)
    expect(sendCommand).toHaveBeenLastCalledWith({ type: 'move_input', axis: { x: -1, y: 0 } })
    sendCommand.mockClear()
    return { wrapper, sendCommand, point, stun, observe, receipt: () => receipt }
}
