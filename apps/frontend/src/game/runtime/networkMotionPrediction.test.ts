import type { CharacterSnapshot, StopCorrectionReceipt } from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { characterFixture, worldFixture } from '../testing/characterFixture'
import { NetworkMotion } from './networkMotion'
import { OwnerMotionLead } from './ownerMotionLead'

function ownerWalk(rtt?: number, mode: 'walking' | 'sneaking' = 'walking') {
    const motion = new NetworkMotion()
    const map = {
        width: 100,
        height: 100,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(10_000).fill(false),
    }
    motion.setMap(map)
    const axis = { x: 1, y: 0 }
    const down = (rtt ?? 0) / 2
    motion.setTiming({
        tickMs: 50,
        manualAxis: () => axis,
        estimateReceiptTime: (t) => (rtt === undefined ? undefined : t + 1000 + down),
    })
    function observe(
        time: number,
        x: number,
        dx: number,
        stopCorrection?: StopCorrectionReceipt,
        path: CharacterSnapshot['path'] = []
    ) {
        const character = characterFixture('hero', {
            path,
            position: { x, y: 80 },
            velocity: { x: dx, y: 0 },
            animation: { action: dx ? 'walk' : 'idle', startedAt: 1000 },
            movement: { mode, dashing: false, dashCooldownMsLeft: 0 },
        })
        const seq = time / 50
        motion.observe(
            {
                ...worldFixture([character], 1000 + time),
                tick: seq + 1,
                stepMs: 50,
                ...(stopCorrection && { stopCorrection }),
            },
            time + down,
            'hero',
            { streamId: 1, seq }
        )
    }
    function draw(time: number) {
        motion.frame(time + down)
        const position = motion.position('hero')!
        motion.recordDrawnOwner(position)
        return position.x
    }
    return { motion, map, axis, observe, draw, down }
}

describe.each([20, 30, 60, 120])('owner rendering at %i FPS', (fps) => {
    it.each([
        { mode: 'walking', rtt: undefined },
        { mode: 'walking', rtt: 0 },
        { mode: 'walking', rtt: 85 },
        { mode: 'walking', rtt: 250 },
        { mode: 'sneaking', rtt: undefined },
        { mode: 'sneaking', rtt: 85 },
    ] as const)('keeps steady $mode with $rtt ms calibration', ({ mode, rtt }) => {
        const { observe, draw } = ownerWalk(rtt, mode)
        const speed = mode === 'walking' ? 0.09 : 0.045
        const lead = mode === 'walking' ? Math.min(100, rtt ?? 0) : 0
        let next = 0
        let maxError = 0
        for (let frame = 0; frame <= fps * 2; frame++) {
            const time = (1000 * frame) / fps
            while (next <= time) {
                observe(next, 80 + next * speed, 50 * speed)
                next += 50
            }
            const x = draw(time)
            // After the lead has ramped up, verify each drawn position, including packet frames.
            if (time >= 500)
                maxError = Math.max(maxError, Math.abs(x - (80 + (time + lead) * speed)))
        }
        expect(maxError).toBeLessThan(1e-6)
    })
})

it('shows a partial first step and keeps up for a 590 ms press with a snapshot before every draw', () => {
    const { observe, draw, axis } = ownerWalk()
    axis.x = 0
    observe(200, 80, 0)
    expect(draw(200)).toBe(80)
    axis.x = 1
    expect(draw(210)).toBe(80)
    observe(250, 83.6, 3.6)
    let displayed = draw(250)
    expect(displayed).toBeCloseTo(83.6)
    for (let t = 300; t <= 800; t += 50) {
        observe(t, 80 + (t - 210) * 0.09, 4.5)
        const x = draw(t)
        expect(x).toBeGreaterThan(displayed)
        displayed = x
    }
    expect(displayed - 80).toBeCloseTo(590 * 0.09, 2)
})

it.each([undefined, 80])('smooths a reversal from a click route to keys with %s ms RTT', (rtt) => {
    const { observe, draw, axis } = ownerWalk(rtt)
    axis.x = 0
    observe(0, 80, 4.5, undefined, [{ x: 180, y: 80 }])
    let displayed = draw(0)
    let largestStep = 0
    axis.x = -1
    // At 90 px/s the transition tick contains 10 ms right and 40 ms left.
    for (let t = 10; t <= 500; t += 10) {
        if (t % 50 === 0) observe(t, 77.3 - (t - 50) * 0.09, t === 50 ? -2.7 : -4.5)
        const x = draw(t)
        largestStep = Math.max(largestStep, Math.abs(x - displayed))
        displayed = x
    }
    expect(largestStep).toBeLessThan(2)
    expect(displayed).toBeCloseTo(77.3 - (450 + (rtt ?? 0)) * 0.09, 1)
})

it('does not extrapolate the old direction from a rejected stop on a mixed step', () => {
    const { motion, axis, observe, draw } = ownerWalk()
    observe(0, 80, 4.5)
    draw(40)
    axis.x = 0
    motion.beginStop('hero', 1, 40)
    axis.x = -1
    motion.cancelStop()
    // 40 ms right, 5 ms still, 5 ms left. The net step still points right.
    observe(50, 83.15, 3.15, { id: 1, status: 'rejected' })
    expect(draw(50)).toBeCloseTo(83.15)
    expect(draw(90)).toBeCloseTo(83.15)
    observe(100, 78.65, -4.5)
    expect(draw(100)).toBeCloseTo(78.65)
})

it.each([1, -1])(
    'ignores the stale walking vector when restarting in direction %i before the receipt',
    (direction) => {
        const { motion, axis, observe, draw, down } = ownerWalk(90)
        for (let t = 0; t <= 1000; t += 50) {
            observe(t, 80 + t * 0.09, 4.5)
            draw(t)
        }
        axis.x = 0
        const stopped = motion.beginStop('hero', 1, 1000 + down)!.position.x
        expect(stopped).toBeCloseTo(178.1)
        expect(draw(1010)).toBe(stopped)
        axis.x = direction
        motion.cancelStop()
        expect(draw(1020)).toBe(stopped)
        observe(1050, 174.5, 4.5)
        expect(draw(1050)).toBe(stopped)
        expect(draw(1090)).toBe(stopped)
        observe(1100, stopped, 0, { id: 1, status: 'accepted' })
        expect(draw(1100)).toBe(stopped)
        observe(1150, stopped + direction * 3.6, direction * 3.6)
        expect((draw(1150) - stopped) * direction).toBeGreaterThanOrEqual(3.6 - 1e-6)
    }
)

it('clips owner continuation at a wall and moves away on a confirmed reversal', () => {
    const { map, observe, draw, axis } = ownerWalk()
    map.solid[5 * map.width + 6] = true
    observe(0, 89.5, 4.5)
    draw(0)
    observe(50, 94, 4.5)
    expect(draw(50)).toBeCloseTo(94)
    expect(draw(90)).toBeLessThan(96)
    observe(100, 94, 0)
    draw(100)
    axis.x = -1
    observe(150, 89.5, -4.5)
    expect(draw(150)).toBeCloseTo(89.5)
    expect(draw(180)).toBeCloseTo(86.8)
})

it.each([
    [20, 80],
    [80, 20],
])('matches the ordinary stop at a known painted frame with %i/%i ms delay', (up, down) => {
    const motion = new NetworkMotion()
    motion.setMap({
        width: 100,
        height: 100,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(10_000).fill(false),
    })
    const axis = { x: 1, y: 0 }
    const start = 1000
    const speed = 0.09
    motion.setTiming({
        tickMs: 50,
        manualAxis: () => axis,
        estimateReceiptTime: (localTime) => localTime + start + up,
    })
    const initial = characterFixture('hero', {
        animation: { action: 'walk', startedAt: start },
        movement: { mode: 'walking', dashing: false, dashCooldownMsLeft: 0 },
        velocity: { x: speed * 50, y: 0 },
    })
    const positionAt = (serverTime: number) => ({ x: 80 + (serverTime - start) * speed, y: 80 })

    function observe(
        seq: number,
        serverTime: number,
        localTime: number,
        overrides?: Partial<CharacterSnapshot>
    ) {
        const character = { ...initial, position: positionAt(serverTime), ...overrides }
        motion.observe(
            {
                ...worldFixture([character], serverTime),
                tick: seq + 1,
                stepMs: 50,
                ...(overrides && { stopCorrection: { id: 1, status: 'accepted' as const } }),
            },
            localTime,
            'hero',
            { streamId: 1, seq }
        )
    }

    for (let seq = 0; seq <= 20; seq++) {
        observe(seq, start + seq * 50, seq * 50 + down)
        motion.frame(seq * 50 + down)
    }
    const release = 1000 + down + 15
    motion.frame(release)
    motion.recordDrawnOwner(motion.position('hero'))
    const request = motion.beginStop('hero', 1, release)
    const serverStop = start + release + up
    const authoritative = positionAt(serverStop)
    expect(request?.position.x).toBeCloseTo(authoritative.x, 2)
    motion.frame(release + 20)
    expect(motion.position('hero')).toEqual(request?.position)

    const ack = release + up + down + 20
    observe(21, serverStop + 20, ack, {
        position: authoritative,
        velocity: { x: 0, y: 0 },
    })
    motion.frame(ack + 100)
    expect(motion.position('hero')).toEqual(authoritative)
})

it('ramps in, caps and expires owner lead without rewinding presentation time', () => {
    const lead = new OwnerMotionLead()
    expect(lead.update(1000, 0, true, 2000)).toBe(1000)
    expect(lead.update(1040, 40, true, 2040)).toBe(1050)
    expect(lead.update(1500, 500, true, 2500)).toBe(1600)
    expect(lead.update(1500, 540, true, undefined)).toBe(1600)
    expect(lead.update(1700, 700, true, undefined)).toBe(1750)
    expect(lead.update(1900, 900, true, undefined)).toBe(1900)
    expect(lead.update(2000, 1000, false, 2500)).toBe(2000)
})
