import type { MotionPingClientMessage } from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { characterFixture, worldFixture } from '../testing/characterFixture'
import { BrowserNetworkMetrics } from './browserNetworkMetrics'
import { MotionReceiptProbes } from './motionReceiptProbes'

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

function ownerAt(x: number) {
    return worldFixture([characterFixture('hero', { position: { x, y: 1 } })], 1000)
}

it('separates confirmed motion from the first drawn displacement and matches stop replies', () => {
    vi.useFakeTimers()
    const metrics = new BrowserNetworkMetrics()
    const motion = metrics.movement
    motion.observe(ownerAt(10), 'hero')
    let drawn = { x: 10, y: 1 }
    motion.readDrawn = () => drawn
    metrics.input({ type: 'move_input', axis: { x: 1, y: 0 } })
    vi.advanceTimersByTime(20)
    motion.observe(ownerAt(9), 'hero')
    vi.advanceTimersByTime(20)
    motion.observe(ownerAt(14), 'hero')
    metrics.frame()
    vi.advanceTimersByTime(550)
    drawn = { x: 14, y: 1 }
    metrics.frame()
    metrics.input({
        type: 'move_input',
        axis: { x: 0, y: 0 },
        stopCorrection: { id: 2, position: drawn, seq: 3, streamId: 1 },
    })
    motion.observe({ ...ownerAt(14), stopCorrection: { id: 1, status: 'accepted' } }, 'hero')
    vi.advanceTimersByTime(80)
    motion.observe({ ...ownerAt(17), stopCorrection: { id: 2, status: 'clamped' } }, 'hero')
    expect(motion.take()).toEqual({
        inputConfirmedMaxMs: 40,
        inputDrawnMaxMs: 590,
        stopReplyMaxMs: 80,
        stopCorrectionMaxPx: 3,
    })
    expect(motion.take()).toEqual({})
})

it('ignores in-flight displacement and stop correction when measuring a quick restart', () => {
    vi.useFakeTimers()
    const metrics = new BrowserNetworkMetrics()
    const motion = metrics.movement
    motion.observe(ownerAt(10), 'hero')
    let drawn = { x: 10, y: 1 }
    motion.readDrawn = () => drawn
    metrics.input({
        type: 'move_input',
        axis: { x: 0, y: 0 },
        stopCorrection: { id: 7, position: drawn, seq: 3, streamId: 1 },
    })
    vi.advanceTimersByTime(10)
    metrics.input({ type: 'move_input', axis: { x: 1, y: 0 } })
    vi.advanceTimersByTime(20)
    motion.observe({ ...ownerAt(14), stopCorrection: { id: 6, status: 'accepted' } }, 'hero')
    vi.advanceTimersByTime(20)
    motion.observe({ ...ownerAt(16), stopCorrection: { id: 7, status: 'clamped' } }, 'hero')
    drawn = { x: 16, y: 1 }
    metrics.frame()
    expect(motion.take()).toEqual({ stopReplyMaxMs: 50, stopCorrectionMaxPx: 6 })

    vi.advanceTimersByTime(20)
    motion.observe(ownerAt(20), 'hero')
    metrics.frame()
    vi.advanceTimersByTime(20)
    drawn = { x: 20, y: 1 }
    metrics.frame()
    expect(motion.take()).toEqual({ inputConfirmedMaxMs: 60, inputDrawnMaxMs: 80 })
})

it('cancels interrupted movement measurements and omits unused optional fields', () => {
    vi.useFakeTimers()
    const metrics = new BrowserNetworkMetrics()
    metrics.movement.observe(ownerAt(10), 'hero')
    const walk = () => metrics.input({ type: 'move_input', axis: { x: 1, y: 0 } })
    walk()
    metrics.input({ type: 'release_input' })
    metrics.movement.observe(ownerAt(11), 'hero')
    walk()
    metrics.setMapLoading(true)
    metrics.movement.observe(ownerAt(12), 'hero')
    metrics.setMapLoading(false)
    walk()
    metrics.visibility(true)
    metrics.visibility(false)
    metrics.movement.observe(ownerAt(13), 'hero')
    walk()
    vi.advanceTimersByTime(5100)
    metrics.movement.observe(ownerAt(14), 'hero')
    expect(metrics.sent(1, performance.now())).not.toHaveProperty('inputConfirmedMaxMs')
})

it('reports high and late RTT independently of the movement estimator', () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const messages: MotionPingClientMessage[] = []
    const probes = new MotionReceiptProbes(
        (message) => messages.push(message),
        new BrowserNetworkMetrics()
    )
    probes.start()
    try {
        const reply = (id: number) =>
            probes.receive(
                { type: 'motion_pong', id, serverReceivedAt: performance.now() },
                performance.now()
            )
        vi.advanceTimersByTime(510)
        reply(1)
        vi.advanceTimersByTime(1690)
        reply(2)
        reply(2)
        reply(300)
        vi.advanceTimersByTime(2800)
        expect(messages.at(-1)?.diagnostics).toMatchObject({
            durationMs: 5000,
            rttMaxMs: 1200,
            rttAvgMs: 855,
            jitterMaxMs: 690,
            unanswered: 4,
            replies: 2,
        })
        expect(probes.estimateReceiptTime(performance.now())).toBeUndefined()
    } finally {
        probes.stop()
    }
})

it('marks loading and hidden periods without counting inactive time as long frames', () => {
    vi.useFakeTimers()
    const metrics = new BrowserNetworkMetrics()
    metrics.setMapLoading(true)
    metrics.frame()
    vi.advanceTimersByTime(500)
    metrics.setMapLoading(false)
    metrics.frame()
    metrics.snapshot()
    vi.advanceTimersByTime(20)
    metrics.frame()
    vi.advanceTimersByTime(80)
    metrics.frame()
    metrics.snapshot()
    expect(metrics.visibility(true)).toMatchObject({
        hidden: true,
        mapLoading: true,
        frameMaxMs: 80,
        fps: 20,
        gapMaxMs: 100,
        gapAvgMs: 100,
        longFrames: 1,
        snapshots: 2,
    })
    vi.advanceTimersByTime(9000)
    metrics.frame()
    metrics.snapshot()
    expect(metrics.visibility(false)).toMatchObject({
        durationMs: 0,
        hidden: false,
        mapLoading: false,
        frameMaxMs: 0,
        longFrames: 0,
        snapshots: 0,
    })
    metrics.frame()
    metrics.snapshot()
    expect(metrics.visibility(true)).toMatchObject({ gapMaxMs: 0, frameMaxMs: 0 })
})
