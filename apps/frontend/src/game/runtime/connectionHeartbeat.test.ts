import type { ClientMessage } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { initial, socketFixture } from './runtimeSocketFixture'

let hidden = false
beforeEach(() => {
    hidden = false
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
})
afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function visibility(value: boolean) {
    hidden = value
    document.dispatchEvent(new Event('visibilitychange'))
}

function setup() {
    const f = socketFixture()
    f.runtime.connect('Hero')
    const socket = f.sockets[0]!
    socket.dispatchEvent(new Event('open'))
    const pings = () =>
        socket.send.mock.calls.flatMap(([raw]) => {
            const message = JSON.parse(raw) as ClientMessage
            return message.type === 'connection_ping' ? [message.id] : []
        })
    const pong = (id: number) => socket.receive({ type: 'connection_pong', id })
    return { ...f, socket, pings, pong }
}

it('starts on welcome and detects a stalled upstream even while world updates and motion pongs arrive', () => {
    const f = setup()
    vi.advanceTimersByTime(4_000)
    expect(f.pings()).toEqual([])
    f.socket.receive(initial)
    vi.advanceTimersByTime(2_999)
    expect(f.pings()).toEqual([1, 2, 3])
    f.socket.receive({ type: 'motion_pong', id: 3, serverReceivedAt: 9_000 })
    f.socket.receive({ ...initial, type: 'snapshot', seq: 1 })
    expect(f.onSnapshot).toHaveBeenCalledOnce()
    expect(f.onDisconnected).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(f.socket.close).toHaveBeenCalledOnce()
    f.socket.dispatchEvent(new Event('close'))
    f.pong(3)
    vi.advanceTimersByTime(5_000)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
    expect(f.onError).not.toHaveBeenCalled()
    expect(f.pings()).toEqual([1, 2, 3])
})

it('accepts a delayed fresh pong, ignoring duplicates, stale, malformed and unsent ids', () => {
    const f = setup()
    f.socket.receive(initial)
    vi.advanceTimersByTime(2_100)
    f.pong(2)
    vi.advanceTimersByTime(2_999)
    expect(f.onDisconnected).not.toHaveBeenCalled()
    for (const id of [1, 2, 3.5, 100]) f.pong(id)
    vi.advanceTimersByTime(1)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
})

it.each([true, false])('reprobes after a long main-thread pause (previous pong %s)', (received) => {
    const f = setup()
    f.socket.receive(initial)
    if (received) f.pong(1)
    // Let the next interval execute after a synchronous loader occupied the main thread.
    const now = performance.now.bind(performance)
    vi.spyOn(performance, 'now').mockImplementation(() => now() + 3_500)
    vi.advanceTimersByTime(1_000)
    expect(f.pings()).toEqual([1, 2])
    f.pong(1)
    vi.advanceTimersByTime(2_999)
    expect(f.onDisconnected).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
})

it('does not delay a real stall when the last response was immediate', () => {
    const f = setup()
    f.socket.receive(initial)
    f.pong(1)
    vi.advanceTimersByTime(2_999)
    expect(f.onDisconnected).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
})

it('keeps probing during a snapshot resync and recognizes a close immediately', () => {
    const f = setup()
    f.socket.receive(initial)
    f.socket.receive({ type: 'snapshot_delta', seq: 3, streamId: 1, baseSeq: 2 })
    for (let id = 1; id <= 7; id++) {
        expect(f.pings().at(-1)).toBe(id)
        f.pong(id)
        vi.advanceTimersByTime(1_000)
    }
    expect(f.onDisconnected).not.toHaveBeenCalled()
    f.socket.dispatchEvent(new Event('close'))
    expect(f.onDisconnected).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(3_000)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
})

it('excludes hidden time and old replies, starting a fresh check when the tab becomes visible', () => {
    const f = setup()
    visibility(true)
    f.socket.receive(initial)
    vi.advanceTimersByTime(15_000)
    expect(f.pings()).toEqual([])
    visibility(false)
    vi.advanceTimersByTime(2_999)
    visibility(true)
    vi.advanceTimersByTime(30_000)
    expect(f.pings()).toEqual([1, 2, 3])
    visibility(false)
    expect(f.pings().at(-1)).toBe(4)
    vi.advanceTimersByTime(2_999)
    f.pong(3)
    expect(f.onDisconnected).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
})

it('cannot miss a real close in a hidden tab or restart retired probes on return', () => {
    const f = setup()
    f.socket.receive(initial)
    visibility(true)
    f.socket.dispatchEvent(new Event('close'))
    expect(f.onDisconnected).toHaveBeenCalledOnce()
    visibility(false)
    vi.advanceTimersByTime(5_000)
    expect(f.onDisconnected).toHaveBeenCalledOnce()
    expect(f.pings()).toEqual([1])
})

it.each(['stop', 'permadeath'])('removes all probes and visibility listeners on %s', (reason) => {
    const f = setup()
    f.socket.receive(initial)
    if (reason === 'stop') f.runtime.close()
    else f.socket.receive({ type: 'event', event: { kind: 'permadeath', actorId: 'hero' } })
    visibility(true)
    visibility(false)
    vi.advanceTimersByTime(5_000)
    expect(f.pings()).toEqual([1])
    expect(f.onDisconnected).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    f.runtime.close()
})
