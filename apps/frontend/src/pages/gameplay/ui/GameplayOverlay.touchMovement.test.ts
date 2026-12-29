import { authoredPhrase, type CharacterSnapshot } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { bowEquipmentFixture } from '@/game/testing/characterFixture'

import { holdStick } from './touchMovementFixture'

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
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: 0 } }]])
    sendCommand.mockClear()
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
    await observe(100_050, {}, null)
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

it('waits for the processed strike even if a target rejection arrives first', async () => {
    const { wrapper, observe, sendCommand } = await startStrike()
    const unavailable = authoredPhrase('combat.actionTargetUnavailable')
    wrapper.vm.receive({ kind: 'notice', actorId: 'enemy', ...unavailable })
    wrapper.vm.receive({ kind: 'notice', actorId: 'hero', ...unavailable })
    await observe(100_050, {}, null)
    expect(sendCommand).not.toHaveBeenCalled()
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

it('clears a repeat interrupted by turning before the first repeat snapshot', async () => {
    const { wrapper, point, sendCommand, observe } = holdStick({
        abilities: { known: ['spark'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(wrapper)
    tapAbility(wrapper)
    expect(sendCommand).toHaveBeenLastCalledWith({
        type: 'auto_action',
        action: { kind: 'ability', abilityId: 'spark' },
    })
    point('pointermove', 50, 20)
    point('pointerup')
    await observe(100_550, { control: idle })
    await observe(101_550, { control: idle })
    expect(wrapper.findAll('.hotbar-slot')[1]!.attributes('aria-pressed')).toBe('false')
    sendCommand.mockClear()
    tapAbility(wrapper)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'use_ability', abilityId: 'spark' }]])
})

it('allows another strike after turning away from an unacknowledged repeat', async () => {
    const { wrapper, point, sendCommand, observe } = await startStrike()
    await wrapper.get('.touch-primary').trigger('click')
    point('pointermove', 50, 20)
    point('pointerup')
    await observe(100_800, { control: idle })
    expect(wrapper.get('.touch-primary').attributes('data-active')).toBe('false')
    sendCommand.mockClear()
    await wrapper.get('.touch-primary').trigger('click')
    expect(sendCommand.mock.calls).toEqual([
        [{ type: 'auto_action', action: { kind: 'attack', targetId: 'enemy', once: true } }],
    ])
})

it('preserves the double tap window across an automatic resume', async () => {
    const { wrapper, sendCommand, observe } = holdStick({
        abilities: { known: ['spark'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(wrapper)
    await observe(100_050, { control: idle })
    expect(sendCommand).toHaveBeenLastCalledWith({ type: 'move_input', axis: { x: -1, y: 0 } })
    tapAbility(wrapper)
    expect(sendCommand).toHaveBeenLastCalledWith({
        type: 'auto_action',
        action: { kind: 'ability', abilityId: 'spark' },
    })
})

function requestBlink() {
    const controls = holdStick({
        abilities: { known: ['blink'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(controls.wrapper)
    expect(controls.sendCommand.mock.calls).toEqual([[{ type: 'use_ability', abilityId: 'blink' }]])
    expect(controls.receipt()).not.toBeNull()
    controls.sendCommand.mockClear()
    return controls
}

it('resumes once after blink even if every snapshot is idle', async () => {
    const { observe, sendCommand } = requestBlink()
    await observe(100_050, { control: idle }, null)
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_100, { control: idle })
    await observe(100_150, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('does not resume on a receipt for the previous command', async () => {
    const { wrapper, receipt, observe, sendCommand } = requestBlink()
    const previous = receipt()
    tapAbility(wrapper)
    expect(receipt()).not.toBe(previous)
    sendCommand.mockClear()
    await observe(100_100, { control: idle }, previous)
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_150, { control: idle })
    await observe(100_200, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('discards the pending resume on release, including a new grip before the reply', async () => {
    const { point, observe, sendCommand } = requestBlink()
    point('pointerup')
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: 0 } }]])
    point('pointerdown')
    point('pointermove', 80, 50)
    expect(sendCommand).toHaveBeenLastCalledWith({ type: 'move_input', axis: { x: 1, y: 0 } })
    sendCommand.mockClear()
    await observe(100_200, { control: idle })
    expect(sendCommand).not.toHaveBeenCalled()
})

it('waits for sniper contact even when movementAt is earlier and control is idle', async () => {
    const { wrapper, observe, sendCommand } = holdStick({
        ...bowEquipmentFixture(),
        abilities: { known: ['sniper_shot'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(wrapper)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'use_ability', abilityId: 'sniper_shot' }]])
    sendCommand.mockClear()
    const combat = {
        defensiveStance: false,
        action: {
            ...swing.action,
            origin: 'ability',
            abilityId: 'sniper_shot',
            movementAt: 100_200,
        },
    } satisfies CharacterSnapshot['combat']
    await observe(100_200, { control: idle, combat })
    await observe(100_299, { control: idle, combat })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_300, { control: idle, combat })
    await observe(100_700, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('can walk during the draw of a mobile quick shot', async () => {
    const { wrapper, observe, sendCommand } = holdStick({
        ...bowEquipmentFixture(),
        abilities: { known: ['shot'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(wrapper)
    sendCommand.mockClear()
    const combat = {
        defensiveStance: false,
        action: { ...swing.action, origin: 'ability', abilityId: 'shot', movementAt: 100_100 },
    } satisfies CharacterSnapshot['combat']
    await observe(100_100, { control: idle, combat })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
    await observe(100_300, { control: idle, combat })
    expect(sendCommand).toHaveBeenCalledTimes(1)
})

it('remembers the latest direction until defensive stance ends', async () => {
    const { wrapper, observe, point, sendCommand } = holdStick({
        equipment: { weapon: { itemId: 'old_sword', instanceId: 'blade' } },
        abilities: { known: ['defensive_stance'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(wrapper)
    await observe(100_100, { combat: { defensiveStance: true } })
    point('pointermove', 50, 20)
    await observe(100_200, { combat: { defensiveStance: true } })
    tapAbility(wrapper)
    expect(sendCommand.mock.calls).toEqual([
        [{ type: 'use_ability', abilityId: 'defensive_stance' }],
        [{ type: 'use_ability', abilityId: 'defensive_stance' }],
    ])
    sendCommand.mockClear()
    await observe(100_300, { combat: { defensiveStance: false } })
    await observe(100_400)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: -1 } }]])
})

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
    await observe(100_050, { control: idle }, null)
    const control = { mode: 'action', targetId: 'enemy', action: spark, waiting: 'action' } as const
    await observe(100_100, { control, combat: swing })
    await observe(100_350, { control, combat: swing })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_800, { control: idle })
    await observe(100_900, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('replays once even if a spark starts between frames and the queue is never visible', async () => {
    const { observe, sendCommand, point } = await requestSpark()
    await observe(100_100, {
        control: idle,
        combat: {
            defensiveStance: false,
            action: { ...swing.action, origin: 'ability', abilityId: 'spark' },
        },
    })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_800, { control: idle })
    await observe(100_900, { control: idle })
    point('pointerup')
    expect(sendCommand.mock.calls).toEqual([
        [{ type: 'move_input', axis: { x: -1, y: 0 } }],
        [{ type: 'move_input', axis: { x: 0, y: 0 } }],
    ])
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

const channel: NonNullable<CharacterSnapshot['abilities']> = {
    known: ['chains'],
    cooldowns: {},
    casting: null,
    barrier: null,
    magicChannel: { abilityId: 'chains', startedAt: 100_100, completesAt: 102_000 },
}

function requestChannel() {
    const controls = holdStick({
        abilities: { known: ['chains'], cooldowns: {}, casting: null, barrier: null },
    })
    tapAbility(controls.wrapper)
    expect(controls.sendCommand.mock.calls).toEqual([
        [{ type: 'use_ability', abilityId: 'chains' }],
    ])
    controls.sendCommand.mockClear()
    return controls
}

it('waits for a stationary magic channel to end even when control is idle', async () => {
    const { observe, sendCommand } = requestChannel()
    await observe(100_100, { control: idle, abilities: channel })
    await observe(101_000, { control: idle, abilities: channel })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(102_000, { control: idle })
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: -1, y: 0 } }]])
})

it('sends a stop even when a stale channel snapshot arrives after a turn', async () => {
    const { observe, point, sendCommand } = requestChannel()
    await observe(100_100, { abilities: channel })
    point('pointermove', 50, 20)
    await observe(100_150, { abilities: channel })
    point('pointerup')
    await observe(100_200)
    expect(sendCommand.mock.calls).toEqual([
        [{ type: 'move_input', axis: { x: 0, y: -1 } }],
        [{ type: 'move_input', axis: { x: 0, y: 0 } }],
    ])
})

it('lets a deliberate turn supersede a cast even before the first channel snapshot', async () => {
    const { point, observe, sendCommand } = requestChannel()
    point('pointermove', 50, 20)
    await observe(100_100, { abilities: channel })
    await observe(100_200)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: -1 } }]])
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

it.each(['hold', 'turn', 'release'])(
    'honors a deliberate turn after an uninterruptible repeated prayer (%s)',
    async (gesture) => {
        const abilities: NonNullable<CharacterSnapshot['abilities']> = {
            known: ['pray'],
            cooldowns: {},
            casting: null,
            barrier: null,
        }
        const { wrapper, sendCommand, point, observe } = holdStick({
            health: { kind: 'exact', current: 3, max: 24 },
            abilities,
        })
        tapAbility(wrapper)
        tapAbility(wrapper)
        expect(sendCommand).toHaveBeenLastCalledWith({ type: 'auto_action', action: prayer })
        sendCommand.mockClear()
        const control = { mode: 'action', targetId: null, action: prayer } as const
        const casting = {
            abilityId: 'pray',
            targetId: 'hero',
            startedAt: 100_100,
            completesAt: 102_500,
            uninterruptible: true,
        } as const
        await observe(100_200, { control, abilities: { ...abilities, casting } })
        if (gesture !== 'hold') point('pointermove', 50, 20)
        await observe(102_499, { control, abilities: { ...abilities, casting } })
        expect(sendCommand).not.toHaveBeenCalled()
        if (gesture === 'release') {
            point('pointerup')
            sendCommand.mockClear()
        }
        await observe(102_500, { control: { ...control, waiting: 'action' } })
        await observe(102_550, { control: { ...control, waiting: 'target' } })
        const slot = wrapper.findAll('.hotbar-slot')[1]!
        expect(sendCommand.mock.calls).toEqual(
            gesture === 'turn' ? [[{ type: 'move_input', axis: { x: 0, y: -1 } }]] : []
        )
        expect(slot.attributes('aria-pressed')).toBe(gesture === 'turn' ? 'false' : 'true')
    }
)

it.each([
    [true, false],
    [false, false],
    [false, true],
])(
    'respects prayer movement with walkWhileCasting=%s, uninterruptible=%s',
    async (walkWhileCasting, uninterruptible) => {
        const abilities: NonNullable<CharacterSnapshot['abilities']> = {
            known: ['pray'],
            cooldowns: {},
            casting: null,
            barrier: null,
        }
        const { wrapper, sendCommand, observe, point } = holdStick({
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
            uninterruptible,
        } as const
        await observe(100_100, { control: idle, abilities: { ...abilities, casting } })
        if (uninterruptible) point('pointermove', 80, 50)
        await observe(100_700, { control: idle, abilities: { ...abilities, casting } })
        expect(sendCommand).toHaveBeenCalledTimes(walkWhileCasting ? 1 : 0)
        await observe(100_800, { control: idle })
        await observe(100_900, { control: idle })
        const axis = { x: uninterruptible ? 1 : -1, y: 0 }
        expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis }]])
    }
)
