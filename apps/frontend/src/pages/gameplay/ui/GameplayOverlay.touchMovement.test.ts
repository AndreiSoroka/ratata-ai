import {
    authoredPhrase,
    type CharacterSnapshot,
    type ClientMessage,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it, onTestFinished, vi } from 'vitest'

import { characterFixture, worldFixture } from '@/game/testing/characterFixture'

import GameplayOverlay from './GameplayOverlay.vue'

function holdStick(overrides: Partial<CharacterSnapshot> = {}) {
    const player = characterFixture('hero', overrides)
    const enemy = characterFixture('enemy', {
        faction: 'monsters',
        relationship: 'hostile',
        position: { x: 20, y: 0 },
    })
    const sendCommand = vi.fn<(command: ClientMessage) => void>()
    const wrapper = mount(GameplayOverlay, {
        props: {
            player,
            characters: [player, enemy],
            snapshot: worldFixture([player, enemy]),
            blocked: false,
            touchControls: true,
            game: {
                sendCommand,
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
    function observe(time: number, patch: Partial<CharacterSnapshot> = {}) {
        const actor = { ...player, ...patch }
        return wrapper.setProps({
            player: actor,
            characters: [actor, enemy],
            snapshot: worldFixture([actor, enemy], time),
        })
    }
    point('pointerdown')
    point('pointermove', 20, 50)
    expect(sendCommand).toHaveBeenLastCalledWith({ type: 'move_input', axis: { x: -1, y: 0 } })
    sendCommand.mockClear()
    return { wrapper, sendCommand, point, stun, observe }
}

async function holdStickThroughStun() {
    const controls = holdStick()
    await controls.stun(900)
    return controls
}

it('resumes a stationary thumb once after stun without another pointer event', async () => {
    const { sendCommand, point, stun } = await holdStickThroughStun()
    await stun(100)
    sendCommand.mockClear()
    await stun(0)
    expect(sendCommand).toHaveBeenLastCalledWith({ type: 'move_input', axis: { x: -1, y: 0 } })
    await stun(0)
    point('pointermove', 18, 50)
    expect(sendCommand).toHaveBeenCalledTimes(1)
    point('pointerup')
    expect(sendCommand).toHaveBeenLastCalledWith({ type: 'move_input', axis: { x: 0, y: 0 } })
})

it('blocks secondary touches on action buttons until stun ends', async () => {
    const { wrapper, sendCommand, stun } = await holdStickThroughStun()
    const dash = wrapper.get('.touch-dash')
    expect(dash.attributes('disabled')).toBeDefined()
    expect(wrapper.get('.touch-primary').attributes('disabled')).toBeDefined()
    dash.element.dispatchEvent(
        new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 8, isPrimary: false })
    )
    expect(sendCommand).not.toHaveBeenCalled()
    await stun(0)
    expect(dash.attributes('disabled')).toBeUndefined()
})

it('remembers a turn made during stun without sending commands before recovery', async () => {
    const { point, stun, sendCommand } = await holdStickThroughStun()
    point('pointermove', 50, 20)
    expect(sendCommand).not.toHaveBeenCalled()
    await stun(0)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: -1 } }]])
})

it.each(['pointerup', 'pointercancel'])('does not resume after %s during stun', async (event) => {
    const { point, stun, sendCommand } = await holdStickThroughStun()
    point(event)
    await stun(0)
    expect(sendCommand).not.toHaveBeenCalled()
})

it('cancels a route with a short stick tap during stun without starting movement', async () => {
    const { point, sendCommand, observe } = holdStick()
    point('pointerup')
    sendCommand.mockClear()
    await observe(100_100, {
        control: { mode: 'route', targetId: null },
        cooldowns: { attackMsLeft: 0, respawnMsLeft: 0, stunMsLeft: 300 },
    })
    point('pointerdown')
    point('pointerdown')
    point('pointerup')
    await observe(100_400)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'cancel_control' }]])
})

const swing = {
    defensiveStance: false,
    action: {
        id: 'hero:1',
        origin: 'basic',
        startedAt: 100_100,
        hitAt: 100_300,
        movementAt: 100_400,
        readyAt: 100_700,
        geometry: { kind: 'rectangles', zones: [] },
    },
} satisfies CharacterSnapshot['combat']

async function startStrike() {
    const controls = holdStick()
    const { wrapper, sendCommand } = controls
    await wrapper.get('.touch-hostile').trigger('click')
    sendCommand.mockClear()
    await wrapper.get('.touch-primary').trigger('click')
    expect(sendCommand.mock.calls).toEqual([
        [{ type: 'move_input', axis: { x: 0, y: 0 } }],
        [{ type: 'auto_action', action: { kind: 'attack', targetId: 'enemy', once: true } }],
    ])
    sendCommand.mockClear()
    return controls
}

it('waits through stale snapshots, windup and movement lock before resuming just once', async () => {
    const { observe, point, sendCommand } = await startStrike()
    await observe(100_050)
    await observe(100_100, { combat: swing })
    point('pointermove', 19, 50)
    await observe(100_300, { combat: swing })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_400, { combat: swing })
    await observe(100_700)
    point('pointermove', 18, 50)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('does not interrupt a queued approach or restart after the thumb lifts', async () => {
    const { observe, point, sendCommand } = await startStrike()
    await observe(100_050, {
        control: {
            mode: 'action',
            targetId: 'enemy',
            action: { kind: 'attack', targetId: 'enemy', once: true },
            waiting: 'range',
        },
    })
    point('pointerup')
    await observe(100_500, { combat: swing })
    expect(sendCommand).not.toHaveBeenCalled()
})

it('resumes when the server rejects our target but ignores unrelated notices', async () => {
    const { wrapper, observe, sendCommand } = await startStrike()
    const unavailable = authoredPhrase('combat.actionTargetUnavailable')
    wrapper.vm.receive({ kind: 'notice', actorId: 'enemy', ...unavailable })
    await observe(100_050)
    expect(sendCommand).not.toHaveBeenCalled()
    wrapper.vm.receive({ kind: 'notice', actorId: 'hero', ...unavailable })
    await observe(100_100)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('never sends movement between repeated strikes', async () => {
    const { wrapper, observe, sendCommand } = await startStrike()
    await wrapper.get('.touch-primary').trigger('click')
    const action = { kind: 'attack', targetId: 'enemy' } as const
    expect(sendCommand.mock.calls).toEqual([[{ type: 'auto_action', action }]])
    sendCommand.mockClear()
    await observe(100_500, {
        combat: swing,
        control: { mode: 'action', targetId: 'enemy', action },
    })
    await observe(100_700, { control: { mode: 'action', targetId: 'enemy', action } })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_800, { control: { mode: 'none', targetId: null } })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

const spark = { kind: 'ability', abilityId: 'spark', targetId: 'enemy', once: true } as const
const prayer = { kind: 'prayer', abilityId: 'pray', targeting: { mode: 'triage' } } as const
const idle = { mode: 'none', targetId: null } as const

function tapAbility(wrapper: ReturnType<typeof holdStick>['wrapper']) {
    wrapper.findAll('.hotbar-slot')[1]!.element.dispatchEvent(
        new PointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 8,
            isPrimary: false,
        })
    )
}

async function requestSpark() {
    const controls = holdStick({
        abilities: { known: ['spark'], cooldowns: {}, casting: null, barrier: null },
    })
    const { wrapper, sendCommand } = controls
    await wrapper.get('.touch-hostile').trigger('click')
    sendCommand.mockClear()
    tapAbility(wrapper)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'auto_action', action: spark }]])
    sendCommand.mockClear()
    return controls
}

it('resumes once after a spark queued behind a previous action, without another drag', async () => {
    const { observe, sendCommand } = await requestSpark()
    await observe(100_050, { control: idle })
    const control = { mode: 'action', targetId: 'enemy', action: spark, waiting: 'action' } as const
    await observe(100_100, { control, combat: swing })
    await observe(100_350, { control, combat: swing })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_800, { control: idle })
    await observe(100_900, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('leaves walking uninterrupted for an instant spark and still stops on release', async () => {
    const { observe, sendCommand, point } = await requestSpark()
    await observe(100_100, {
        control: idle,
        combat: {
            defensiveStance: false,
            action: { ...swing.action, origin: 'ability', abilityId: 'spark' },
        },
    })
    await observe(100_800, { control: idle })
    expect(sendCommand).not.toHaveBeenCalled()
    point('pointerup')
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: 0 } }]])
})

it('does not resume after releasing the stick while a spark is queued', async () => {
    const { observe, sendCommand, point } = await requestSpark()
    await observe(100_100, {
        control: { mode: 'action', targetId: 'enemy', action: spark, waiting: 'action' },
    })
    point('pointerup')
    sendCommand.mockClear()
    await observe(100_800, { control: idle })
    expect(sendCommand).not.toHaveBeenCalled()
})

it('waits for a stationary magic channel to end even when control is idle', async () => {
    const { observe, sendCommand } = holdStick()
    const abilities: NonNullable<CharacterSnapshot['abilities']> = {
        known: ['chains'],
        cooldowns: {},
        casting: null,
        barrier: null,
        magicChannel: { abilityId: 'chains', startedAt: 100_100, completesAt: 102_000 },
    }
    await observe(100_100, { control: idle, abilities })
    await observe(101_000, { control: idle, abilities })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(102_000, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('waits for prayer repeat to end before restoring the held direction', async () => {
    const { wrapper, sendCommand, observe } = holdStick({
        health: { kind: 'exact', current: 2, max: 24 },
        abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(wrapper)
    tapAbility(wrapper)
    expect(sendCommand.mock.calls).toEqual([
        [{ type: 'use_ability', abilityId: 'pray', targeting: prayer.targeting }],
        [{ type: 'auto_action', action: prayer }],
    ])
    sendCommand.mockClear()
    const control = { mode: 'action', targetId: null, action: prayer } as const
    await observe(100_100, { control: { ...control, waiting: 'action' } })
    await observe(100_500, { control: { ...control, waiting: 'target' } })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_800, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it.each([true, false])(
    'respects a single prayer with walkWhileCasting=%s',
    async (walkWhileCasting) => {
        const abilities: NonNullable<CharacterSnapshot['abilities']> = {
            known: ['pray'],
            cooldowns: {},
            casting: null,
            barrier: null,
        }
        const { wrapper, sendCommand, observe } = holdStick({
            health: { kind: 'exact', current: 2, max: 24 },
            abilities,
        })
        tapAbility(wrapper)
        expect(sendCommand.mock.calls).toEqual([
            [{ type: 'use_ability', abilityId: 'pray', targeting: prayer.targeting }],
        ])
        sendCommand.mockClear()
        const casting = {
            abilityId: 'pray',
            targetId: 'hero',
            startedAt: 100_100,
            completesAt: 100_800,
            walkWhileCasting,
        } as const
        await observe(100_100, { control: idle, abilities: { ...abilities, casting } })
        await observe(100_700, { control: idle, abilities: { ...abilities, casting } })
        expect(sendCommand).not.toHaveBeenCalled()
        await observe(100_800, { control: idle })
        await observe(100_900, { control: idle })
        expect(sendCommand.mock.calls).toEqual(
            walkWhileCasting ? [] : [[{ type: 'move_input', axis: { x: -1, y: 0 } }]]
        )
    }
)
