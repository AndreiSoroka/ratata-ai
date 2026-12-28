import type { ClientMessage } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { characterFixture } from '../testing/characterFixture'
import { RuntimeMovementControls } from './runtimeMovementControls'
import { handleRuntimeShortcut } from './runtimeShortcuts'

const key = (code: string, repeat = false) =>
    new KeyboardEvent('keydown', { code, repeat, cancelable: true })

describe('shared movement commands', () => {
    it('sends each changed axis once and cancels control separately only on a neutral key press', () => {
        const commands: ClientMessage[] = []
        const controls = new RuntimeMovementControls((command) => {
            commands.push(controls.prepareCommand(command))
        })
        controls.move('KeyD')
        controls.move('ArrowRight')
        controls.keyUp('KeyD')
        controls.move('KeyA')
        controls.keyUp('ArrowRight')
        controls.keyUp('KeyA')
        expect(commands).toEqual([
            { type: 'move_input', axis: { x: 1, y: 0 } },
            { type: 'cancel_control' },
            { type: 'move_input', axis: { x: 0, y: 0 } },
            { type: 'move_input', axis: { x: -1, y: 0 } },
            { type: 'move_input', axis: { x: 0, y: 0 } },
        ])
    })
    it('reasserts the same direction when a new movement key interrupts auto-gathering', () => {
        const commands: ClientMessage[] = []
        const controls = new RuntimeMovementControls((command) => {
            commands.push(controls.prepareCommand(command))
        })
        controls.move('KeyD')
        controls.sendCommand({
            type: 'auto_action',
            action: { kind: 'gather', nodeId: 'orchard', operation: 'pick_apples' },
        })
        commands.length = 0
        controls.move('ArrowRight')
        controls.keyUp('KeyD')
        controls.keyUp('ArrowRight')
        expect(commands).toEqual([
            { type: 'move_input', axis: { x: 1, y: 0 } },
            { type: 'move_input', axis: { x: 0, y: 0 } },
        ])
    })
    it('ignores both Shift keys and keeps sneak and dash as separate explicit actions', () => {
        const send = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls(send)
        expect(controls.keyDown(key('ShiftLeft'))).toBe(false)
        expect(controls.keyDown(key('ShiftRight'))).toBe(false)
        expect(send).not.toHaveBeenCalled()
        controls.keyDown(key('KeyC'))
        controls.keyDown(key('KeyC', true))
        expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'movement_mode', mode: 'sneaking' })
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'walking' })
    })
    it('lets C enter stealth with one press after a server stun or death interrupts it', () => {
        const send = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls(send)
        controls.keyDown(key('KeyC'))
        controls.observe(characterFixture('hero', { alive: false }))
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'sneaking' })
    })
    it('resets sneak on a walking prayer without requiring held movement to be released', () => {
        const send = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls(send)
        const walking = characterFixture('hero', {
            movement: { mode: 'walking', dashing: false, dashCooldownMsLeft: 0 },
        })
        const praying = characterFixture('hero', {
            ...walking,
            abilities: {
                known: [],
                cooldowns: {},
                barrier: null,
                casting: {
                    abilityId: 'pray_road',
                    targetId: walking.id,
                    startedAt: 5,
                    completesAt: 3005,
                    walkWhileCasting: true,
                },
            },
        })
        controls.keyDown(key('KeyC'))
        expect(controls.observe(praying)).toBe(false)
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenCalledTimes(1)
        controls.observe({
            ...praying,
            movement: { mode: 'sneaking', dashing: false, dashCooldownMsLeft: 0 },
        })
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'walking' })
        controls.observe(walking)
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'sneaking' })
    })
})

describe('stunned movement', () => {
    it('cancels a route on a tap during stun without moving after recovery', () => {
        const sent = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls(sent)
        const hero = characterFixture('hero')
        controls.observe({
            ...hero,
            path: [{ x: 180, y: 80 }],
            cooldowns: { ...hero.cooldowns, stunMsLeft: 100 },
        })
        controls.move('KeyD')
        expect(sent).toHaveBeenCalledExactlyOnceWith({ type: 'cancel_control' })
        controls.keyUp('KeyD')
        controls.observe(hero)
        expect(sent).toHaveBeenCalledTimes(1)
    })
    it('suspends held movement during stun and resumes the remaining direction', () => {
        const sent = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls((command) =>
            sent(controls.prepareCommand(command))
        )
        const hero = characterFixture('hero')
        controls.move('KeyW')
        controls.observe({
            ...hero,
            cooldowns: { ...hero.cooldowns, stunMsLeft: 100 },
        })
        sent.mockClear()
        expect(controls.manualAxis).toEqual({ x: 0, y: 0 })
        controls.move('KeyD')
        controls.keyUp('KeyW')
        expect(sent).toHaveBeenCalledExactlyOnceWith({ type: 'cancel_control' })
        sent.mockClear()
        controls.observe(hero)
        expect(sent).toHaveBeenCalledExactlyOnceWith({
            type: 'move_input',
            axis: { x: 1, y: 0 },
        })
    })
    it.each(['release', 'focus loss', 'death'])(
        'discards pre-stun movement after %s',
        (interruption) => {
            const sent = vi.fn<(command: ClientMessage) => void>()
            const controls = new RuntimeMovementControls((command) =>
                sent(controls.prepareCommand(command))
            )
            const hero = characterFixture('hero')
            controls.move('KeyW')
            controls.observe({
                ...hero,
                cooldowns: { ...hero.cooldowns, stunMsLeft: 100 },
            })
            sent.mockClear()
            if (interruption === 'release') controls.prepareCommand({ type: 'release_input' })
            if (interruption === 'death') controls.observe({ ...hero, alive: false })
            controls.observe(hero, { canResume: () => interruption !== 'focus loss' })
            expect(sent).not.toHaveBeenCalled()
        }
    )

    it.each(['location', 'identity'] as const)(
        'discards pre-stun movement when the %s changes before recovery',
        (change) => {
            const sent = vi.fn<(command: ClientMessage) => void>()
            const controls = new RuntimeMovementControls((command) =>
                sent(controls.prepareCommand(command))
            )
            const hero = characterFixture('hero')
            const original = { locationId: 'map-2-2' }
            controls.observe(hero, original)
            controls.move('KeyW')
            const stunned = { ...hero, cooldowns: { ...hero.cooldowns, stunMsLeft: 100 } }
            controls.observe(stunned, original)
            sent.mockClear()
            const next = { locationId: change === 'location' ? 'map-2-3' : original.locationId }
            const current = { ...stunned, id: change === 'identity' ? 'next-hero' : hero.id }
            controls.observe(current, next)
            controls.observe({ ...current, cooldowns: hero.cooldowns }, next)
            expect(sent).not.toHaveBeenCalled()
        }
    )
})

describe('movement modes', () => {
    it('never retries a stale mode on release, rejection, or reconnect', () => {
        const send = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls(send)
        const walking = characterFixture('hero', {
            movement: { mode: 'walking', dashing: false, dashCooldownMsLeft: 0 },
        })
        controls.keyDown(key('KeyC'))
        controls.sendCommand({ type: 'release_input' })
        controls.sendCommand({ type: 'move_input', axis: { x: 0, y: 0 } })
        expect(send).toHaveBeenCalledTimes(3)
        controls.observe(walking)
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'sneaking' })
        controls.observe(undefined)
        controls.observe(walking)
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'sneaking' })
        controls.observe({
            ...walking,
            movement: { mode: 'sneaking', dashing: false, dashCooldownMsLeft: 0 },
        })
        controls.keyDown(key('KeyC'))
        expect(send).toHaveBeenLastCalledWith({ type: 'movement_mode', mode: 'walking' })
    })
    it('sends one dash, leaves Q unused, and follows the authoritative end of stealth', () => {
        const send = vi.fn<(command: ClientMessage) => void>()
        const controls = new RuntimeMovementControls(send)
        controls.keyDown(key('KeyC'))
        controls.keyDown(key('Space'))
        controls.keyDown(key('Space', true))
        expect(send.mock.calls.filter(([message]) => message.type === 'dash')).toHaveLength(1)
        controls.observe(
            characterFixture('hero', {
                movement: { mode: 'walking', dashing: true, dashCooldownMsLeft: 2500 },
            })
        )
        const noOp = () => undefined
        const handled = handleRuntimeShortcut(key('KeyQ'), {
            pickup: noOp,
            inventory: noOp,
            context: undefined,
        })
        expect(handled).toBe(false)
    })
})
