import { expect, it } from 'vitest'

import { characterCatalog } from '../assets/characterCatalog'
import { characterFixture } from '../testing/characterFixture'
import { characterFrame } from './characterFrame'
import { SlimeJump } from './slimeJump'

function slime() {
    return characterFixture('slime', {
        visualId: 'slime',
        facing: 'right',
        animation: { action: 'walk', startedAt: 0 },
    })
}

it.each([30, 60, 120])('shows every jump frame over a single 16px stride at %i FPS', (fps) => {
    const actor = slime()
    const jump = new SlimeJump()
    const frames = new Set<number | undefined>()
    for (let frame = 0; frame * 82 < fps * 16; frame++) {
        const x = (frame * 82) / fps
        const elapsed = (frame * 1000) / fps
        const phase = jump.phase(actor, { x, y: 0 })
        frames.add(characterFrame(characterCatalog.slime, actor, elapsed, undefined, phase)?.frame)
    }
    expect([...frames]).toEqual([0, 1, 2, 3, 4, 5])
    expect(jump.phase(actor, { x: 16, y: 0 })).toBeCloseTo(0)
})

it('preserves the jump through turns but holds on a frozen frame and resets at stops or blinks', () => {
    const actor = slime()
    const jump = new SlimeJump()
    const at = (x: number, y: number) => jump.phase(actor, { x, y })
    expect(at(0, 0)).toBe(0)
    expect(at(4, 0)).toBe(0.25)
    actor.facing = 'up'
    expect(at(4, -4)).toBe(0.5)
    expect(at(4, -4)).toBe(0.5)
    actor.movement!.positionDiscontinuity = 1
    expect(at(6, -6)).toBe(0)
    expect(at(6, -10)).toBe(0.25)
    actor.animation.action = 'idle'
    expect(at(6, -10)).toBe(0)
    actor.animation.action = 'walk'
    expect(at(6, -14)).toBe(0.25)
    expect(at(160, -14)).toBe(0)
})

it('allows hurt, attack and death to override jump frames', () => {
    const actor = slime()
    const frame = (hurt?: number) => characterFrame(characterCatalog.slime, actor, 0, hurt, 0.8)
    expect(frame()?.frame).toBe(4)
    expect(frame(0)).toMatchObject({ action: 'damaged', frame: 0 })
    actor.animation.action = 'attack'
    expect(frame()).toMatchObject({ action: 'attack', frame: 0 })
    actor.alive = false
    expect(frame(0)).toMatchObject({ action: 'death', frame: 0 })
})
