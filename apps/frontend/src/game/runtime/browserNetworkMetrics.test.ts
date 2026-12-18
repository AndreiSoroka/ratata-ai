import type { MotionPingClientMessage } from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { BrowserNetworkMetrics } from './browserNetworkMetrics'
import { MotionReceiptProbes } from './motionReceiptProbes'

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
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
