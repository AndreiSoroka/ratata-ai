import type { GameEventPayload } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'
import { nextTick } from 'vue'

import { holdStick } from './touchMovementFixture'

const stun = {
    kind: 'status',
    actorId: 'enemy',
    targetId: 'hero',
    statusId: 'stun',
    expiresAt: 100_400,
} satisfies GameEventPayload

const left = { type: 'move_input', axis: { x: -1, y: 0 } }

it('resumes once if every snapshot during the reported stun was skipped', async () => {
    const { wrapper, observe, sendCommand } = holdStick()
    wrapper.vm.receive(stun)
    await observe(100_550)
    wrapper.vm.receive(stun)
    await observe(100_750)
    expect(sendCommand.mock.calls).toEqual([[left]])
})

it.each([1, 2])(
    'ignores %i prayer taps during an event-only stun without arming repeat',
    async (count) => {
        const { wrapper, sendCommand, observe, receipt } = holdStick({
            health: { kind: 'exact', current: 3, max: 24 },
            abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
        })
        const slot = wrapper.findAll('.hotbar-slot')[1]!
        const tap = () =>
            slot.element.dispatchEvent(
                new PointerEvent('pointerdown', {
                    pointerType: 'touch',
                    pointerId: 8,
                    isPrimary: false,
                })
            )
        wrapper.vm.receive(stun)
        await nextTick()
        for (let index = 0; index < count; index++) tap()
        expect(sendCommand).not.toHaveBeenCalled()
        expect(slot.attributes('aria-disabled')).toBe('true')
        await observe(100_450)
        expect(sendCommand.mock.calls).toEqual([[left]])
        expect(slot.attributes('aria-pressed')).toBe('false')
        sendCommand.mockClear()
        tap()
        expect(sendCommand.mock.calls).toEqual([
            [{ type: 'use_ability', abilityId: 'pray', targeting: { mode: 'triage' } }],
        ])
        expect(receipt()).not.toBeNull()
        await observe(100_500, {}, null)
        expect(sendCommand).toHaveBeenCalledTimes(1)
    }
)

it('waits for the latest stun deadline and resumes in the last direction', async () => {
    const { wrapper, observe, point, sendCommand } = holdStick()
    wrapper.vm.receive({ ...stun, expiresAt: 100_700 })
    wrapper.vm.receive(stun)
    point('pointermove', 50, 20)
    await observe(100_699)
    expect(wrapper.get('.touch-primary').attributes('disabled')).toBeDefined()
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_700)
    await observe(100_750)
    expect(wrapper.get('.touch-primary').attributes('disabled')).toBeUndefined()
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: -1 } }]])
})

it('still respects a later snapshot describing an active stun', async () => {
    const { wrapper, observe, sendCommand } = holdStick()
    wrapper.vm.receive(stun)
    await observe(stun.expiresAt, {
        cooldowns: { attackMsLeft: 0, respawnMsLeft: 0, stunMsLeft: 200 },
    })
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_600)
    expect(sendCommand.mock.calls).toEqual([[left]])
})

it('preserves the pending action receipt across a stun event', async () => {
    const { wrapper, observe, sendCommand, receipt } = holdStick()
    await wrapper.get('.touch-hostile').trigger('click')
    await wrapper.get('.touch-primary').trigger('click')
    await wrapper.get('.touch-primary').trigger('click')
    expect(wrapper.get('.touch-primary').attributes('data-active')).toBe('true')
    expect(receipt()).not.toBeNull()
    sendCommand.mockClear()
    wrapper.vm.receive(stun)
    await observe(100_500, {}, null)
    expect(wrapper.get('.touch-primary').attributes('data-active')).toBe('false')
    expect(sendCommand).not.toHaveBeenCalled()
    await observe(100_550)
    expect(sendCommand.mock.calls).toEqual([[left]])
})

it('discards the pending resume when the thumb lifts before the next snapshot', async () => {
    const { wrapper, observe, point, sendCommand } = holdStick()
    wrapper.vm.receive(stun)
    point('pointerup')
    await observe(100_500)
    expect(sendCommand.mock.calls).toEqual([[{ type: 'move_input', axis: { x: 0, y: 0 } }]])
})

it('ignores expired or unrelated status events while walking', async () => {
    const { wrapper, observe, sendCommand } = holdStick()
    wrapper.vm.receive({ ...stun, expiresAt: 100_000 })
    wrapper.vm.receive({ ...stun, targetId: 'enemy' })
    wrapper.vm.receive({ ...stun, statusId: 'barrier' })
    await nextTick()
    expect(wrapper.get('.touch-primary').attributes('disabled')).toBeUndefined()
    await observe(100_500)
    expect(sendCommand).not.toHaveBeenCalled()
})
