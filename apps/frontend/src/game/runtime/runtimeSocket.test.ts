import {
    CONTRACT_PROTOCOL_VERSION,
    type GameEventPayload,
    type JoinClientMessage,
    PLAYER_LOGOUT_CLOSE_CODE,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { characterFixture, worldFixture } from '../testing/characterFixture'
import { resolveWorldMapUrl, RuntimeSocket } from './runtimeSocket'
import { identity, initial, socketFixture } from './runtimeSocketFixture'
import type { RuntimeSocketHandlers } from './runtimeSocketMessages'

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.useRealTimers()
})
const joinSelections: Pick<JoinClientMessage, 'heroClass' | 'archetype' | 'createOnly'>[] = [
    { heroClass: 'ranger' },
    { heroClass: 'ranger', createOnly: false },
    { heroClass: 'ranger', createOnly: true },
    { archetype: 'slime', createOnly: true },
]
it.each(joinSelections)(
    'sends the selected options and only sets createOnly for a generated proposal (%j)',
    ({ createOnly, ...selection }) => {
        const { runtime, sockets } = socketFixture()
        runtime.connect('Hero', { ...selection, createOnly })
        sockets[0]!.dispatchEvent(new Event('open'))
        const { send } = sockets[0]!
        expect(send).toHaveBeenCalledOnce()
        expect(JSON.parse(send.mock.calls[0]![0])).toEqual({
            type: 'join',
            nickname: 'Hero',
            ...selection,
            requestResumeToken: true,
            ...(createOnly === true ? { createOnly: true } : {}),
        })
    }
)

it('bounds retries with the same authenticated join when the previous socket is still attached', () => {
    vi.useFakeTimers()
    const { runtime, sockets, onError, onDisconnected } = socketFixture(identity)
    const connectionToken = 'B'.repeat(43)
    runtime.connect('Hero', { resumeToken: 'A'.repeat(43), connectionToken })
    const socket = sockets[0]!
    const { send } = socket
    socket.dispatchEvent(new Event('open'))
    const busy = () => socket.receive({ type: 'error', code: 'resume_busy' })
    for (const delay of [100, 250, 500, 1_000, 1_500, 1_500, 1_500]) {
        busy()
        vi.advanceTimersByTime(delay)
    }
    busy()
    socket.dispatchEvent(new Event('close'))
    expect(sockets).toHaveLength(1)
    expect(onDisconnected).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(8)
    expect(JSON.parse(send.mock.calls[0]![0]).connectionToken === connectionToken).toBe(true)
    expect(send.mock.calls.every(([payload]) => payload === send.mock.calls[0]?.[0])).toBe(true)
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'resume_busy')
    runtime.close()
})

it.each([false, true])(
    'reports an interrupted session once on close (preceded by error: %s)',
    (error) => {
        const f = socketFixture()
        f.runtime.connect('Hero')
        const socket = f.sockets[0]!
        socket.receive(initial)
        if (error) socket.dispatchEvent(new Event('error'))
        expect(f.onDisconnected).not.toHaveBeenCalled()
        socket.dispatchEvent(new Event('close'))
        socket.dispatchEvent(new Event('close'))
        expect(f.onStatus).toHaveBeenLastCalledWith('Disconnected')
        expect(f.onDisconnected).toHaveBeenCalledOnce()
        expect(f.onError).not.toHaveBeenCalled()
    }
)

it('treats a failed initial connection as one join error without initiating recovery', () => {
    const f = socketFixture()
    f.runtime.connect('Hero')
    const socket = f.sockets[0]!
    socket.dispatchEvent(new Event('error'))
    socket.dispatchEvent(new Event('close'))
    expect(f.onError).toHaveBeenCalledOnce()
    expect(f.onDisconnected).not.toHaveBeenCalled()
})

it.each(['exit', 'permadeath', 'replaced'])('ignores a close after %s', (reason) => {
    const f = socketFixture()
    f.runtime.connect('Hero')
    const socket = f.sockets[0]!
    socket.receive(initial)
    if (reason === 'exit') f.runtime.close()
    if (reason === 'permadeath')
        socket.receive({ type: 'event', event: { kind: 'permadeath', actorId: 'hero' } })
    if (reason === 'replaced') {
        f.runtime.connect('New hero')
        f.sockets[1]!.receive(initial)
    }
    socket.dispatchEvent(new Event('error'))
    socket.dispatchEvent(new Event('close'))
    expect(f.onError).not.toHaveBeenCalled()
    expect(f.onDisconnected).not.toHaveBeenCalled()
    f.runtime.close()
})

it.each(['logout', 'teardown', 'pending', 'retired', 'closing'])(
    'marks only an explicit logout from an active session (%s)',
    (reason) => {
        const f = socketFixture()
        f.runtime.connect('Hero')
        const socket = f.sockets[0]!
        if (reason !== 'pending') socket.receive(initial)
        if (reason === 'retired')
            socket.receive({ type: 'event', event: { kind: 'permadeath', actorId: 'hero' } })
        if (reason === 'closing') Object.defineProperty(socket, 'readyState', { value: 2 })
        if (reason === 'teardown') f.runtime.close()
        else f.runtime.close('logout')
        socket.dispatchEvent(new Event('close'))
        const expected = reason === 'logout' ? [PLAYER_LOGOUT_CLOSE_CODE] : []
        expect(socket.close.mock.calls).toEqual([expected])
        expect(f.onDisconnected).not.toHaveBeenCalled()
    }
)

it('never falls back to joining by name when a reconnect lacks a valid credential', () => {
    const f = socketFixture(identity)
    f.runtime.connect('Hero')
    expect(f.sockets).toHaveLength(0)
    expect(f.onError).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'resume_invalid')
})

it.each([
    ['protocol', { protocolVersion: 'unknown' }],
    ['stream', { streamId: 0 }],
    ['sequence', { seq: 1 }],
    ['missing snapshot', { snapshot: undefined }],
    [
        'missing owner',
        { snapshot: { ...initial.snapshot, characters: [characterFixture('other')] } },
    ],
    [
        'foreign owner',
        {
            playerId: 'other',
            snapshot: { ...initial.snapshot, characters: [characterFixture('other')] },
        },
    ],
    ['missing epoch', { snapshot: { ...initial.snapshot, serverEpoch: undefined } }],
    ['changed epoch', { snapshot: { ...initial.snapshot, serverEpoch: 'world-b' } }],
] as const)(
    'rejects a reconnect with invalid %s before publishing a snapshot or credential',
    (_, overrides) => {
        const f = socketFixture(identity)
        f.runtime.connect('Hero', { resumeToken: 'A'.repeat(43) })
        const socket = f.sockets[0]!
        socket.receive({ ...initial, ...overrides, resumeToken: 'B'.repeat(43) })
        socket.receive(initial)
        socket.dispatchEvent(new Event('close'))
        expect(socket.close).toHaveBeenCalledOnce()
        expect(f.onError).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'protocol')
        expect(f.onDisconnected).not.toHaveBeenCalled()
        expect(f.onWorldInit).not.toHaveBeenCalled()
        expect(f.onSnapshot).not.toHaveBeenCalled()
    }
)

it('cancels a busy retry and rejects stale or duplicate replies after another attempt succeeds', () => {
    vi.useFakeTimers()
    const f = socketFixture(identity)
    const join = () => f.runtime.connect('Hero', { resumeToken: 'A'.repeat(43) })
    join()
    const old = f.sockets[0]!
    old.dispatchEvent(new Event('open'))
    f.runtime.send({ type: 'chat', text: 'blocked' })
    old.receive({ type: 'error', code: 'resume_busy' })
    join()
    const current = f.sockets[1]!
    current.dispatchEvent(new Event('open'))
    current.receive(initial)
    current.receive({ ...initial, playerId: 'other' })
    old.receive(initial)
    old.receive({ type: 'error', code: 'resume_invalid' })
    old.dispatchEvent(new Event('close'))
    vi.advanceTimersByTime(200)
    expect(old.send).toHaveBeenCalledOnce()
    const joins = current.send.mock.calls.filter(([data]) => JSON.parse(data).type === 'join')
    expect(joins.length).toBe(1)
    expect(f.onWorldInit).toHaveBeenCalledOnce()
    expect(f.onError).not.toHaveBeenCalled()
    expect(f.onDisconnected).not.toHaveBeenCalled()
    f.runtime.close()
})

it.each(['0.1.0', '0.2.0', '0.15.0'])(
    'rejects protocol %s before delivering legacy resource snapshots to presentation',
    (protocolVersion) => {
        const sockets: EventTarget[] = []
        const close = vi.fn<() => void>()
        class TestSocket extends EventTarget {
            public close = close
            public constructor() {
                super()
                sockets.push(this)
            }
        }
        vi.stubGlobal('WebSocket', TestSocket)
        const onSnapshot = vi.fn<() => void>(),
            onWorldInit = vi.fn<() => void>(),
            onError = vi.fn<(message: string) => void>()
        const socket = new RuntimeSocket({
            isStopped: () => false,
            onSnapshot,
            onWorldInit,
            onError,
            onEvent: vi.fn<(event: GameEventPayload) => void>(),
            onStatus: vi.fn<(status: string) => void>(),
        })
        socket.connect('Hero')
        sockets[0]!.dispatchEvent(
            new MessageEvent('message', {
                data: JSON.stringify({
                    type: 'world_init',
                    protocolVersion,
                    snapshot: { characters: [] },
                }),
            })
        )
        sockets[0]!.dispatchEvent(
            new MessageEvent('message', {
                data: JSON.stringify({ type: 'snapshot', snapshot: { characters: [] } }),
            })
        )
        expect(close).toHaveBeenCalledOnce()
        expect(onError).toHaveBeenCalledWith(
            expect.stringContaining('Перезапустите сервер'),
            'protocol'
        )
        expect(onSnapshot).not.toHaveBeenCalled()
        expect(onWorldInit).not.toHaveBeenCalled()
    }
)
it('ignores late messages from a retired client runtime after starting another life', () => {
    const sockets: EventTarget[] = []
    class TestSocket extends EventTarget {
        public static readonly OPEN = 1
        public readonly readyState = TestSocket.OPEN
        public readonly send = vi.fn<(data: string) => void>()
        public readonly close = vi.fn<() => void>()
        public constructor() {
            super()
            sockets.push(this)
        }
    }
    vi.stubGlobal('WebSocket', TestSocket)
    let stopped = false
    const onEvent = vi.fn<(event: GameEventPayload) => void>()
    const onStatus = vi.fn<(status: string) => void>()
    const onSnapshot = vi.fn<() => void>()
    const onWorldInit = vi.fn<() => void>()
    const onError = vi.fn<(message: string) => void>()
    const runtime = new RuntimeSocket({
        isStopped: () => stopped,
        onEvent,
        onStatus,
        onSnapshot,
        onWorldInit,
        onError,
    })
    runtime.connect('Hero', { heroClass: 'cleric' })
    const receive = (data: unknown) =>
        sockets[0]?.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
    receive({
        type: 'world_init',
        streamId: 1,
        seq: 0,
        protocolVersion: CONTRACT_PROTOCOL_VERSION,
        playerId: 'old',
        snapshot: worldFixture([characterFixture('old')]),
    })
    onWorldInit.mockClear()
    const event = { kind: 'notice', actorId: 'old', text: 'Before retirement' }
    receive({ type: 'event', event, serverTime: 100_020 })
    expect(onEvent).toHaveBeenCalledOnce()
    expect(onEvent).toHaveBeenCalledWith(event, 100_020)
    stopped = true
    receive({ type: 'event', event: { kind: 'permadeath', actorId: 'old' } })
    receive({ type: 'snapshot', snapshot: { characters: [] } })
    receive({ type: 'world_init', playerId: 'old', snapshot: { characters: [] } })
    receive({ type: 'error', message: 'Late old socket error' })
    expect(onEvent).toHaveBeenCalledOnce()
    expect(onSnapshot).not.toHaveBeenCalled()
    expect(onWorldInit).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    runtime.close()
})

it('retires only the local socket before defeat handlers can send commands', () => {
    vi.useFakeTimers()
    const sockets: EventTarget[] = []
    const send = vi.fn<(data: string) => void>()
    class TestSocket extends EventTarget {
        public static readonly OPEN = 1
        public readonly readyState = TestSocket.OPEN
        public readonly send = send
        public close(): void {}
        public constructor() {
            super()
            sockets.push(this)
        }
    }
    vi.stubGlobal('WebSocket', TestSocket)
    const onError = vi.fn<(message: string, code?: string) => void>()
    const runtime = new RuntimeSocket({
        isStopped: () => false,
        onError,
        onEvent: () => runtime.send({ type: 'release_input' }),
        onSnapshot: vi.fn<() => void>(),
        onStatus: vi.fn<() => void>(),
        onWorldInit: vi.fn<() => void>(),
    })
    const receive = (socket: EventTarget, data: unknown) =>
        socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
    runtime.connect('Hero')
    const old = sockets[0]!
    receive(old, {
        type: 'world_init',
        streamId: 1,
        seq: 0,
        protocolVersion: CONTRACT_PROTOCOL_VERSION,
        playerId: 'old',
        snapshot: worldFixture([characterFixture('old')]),
    })
    send.mockClear()
    receive(old, { type: 'event', event: { kind: 'permadeath', actorId: 'someone-else' } })
    expect(send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'release_input' }))
    send.mockClear()
    receive(old, { type: 'event', event: { kind: 'permadeath', actorId: 'old' } })
    receive(old, { type: 'error', code: 'not_joined' })
    vi.advanceTimersByTime(6000)
    expect(onError).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()

    runtime.connect('New hero')
    const fresh = sockets[1]!
    fresh.dispatchEvent(new Event('open'))
    receive(old, { type: 'error', code: 'not_joined' })
    expect(send).toHaveBeenCalledOnce()
    expect(JSON.parse(send.mock.calls[0]![0])).toMatchObject({ type: 'join', nickname: 'New hero' })
    expect(onError).not.toHaveBeenCalled()
    receive(fresh, { type: 'error', code: 'not_joined' })
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'not_joined')
    runtime.close()
})

it('does not create a stopped connection or send a join when an old socket opens late', () => {
    const sockets: EventTarget[] = []
    const send = vi.fn<(data: string) => void>()
    class TestSocket extends EventTarget {
        public static readonly OPEN = 1
        public readonly readyState = 1
        public send = send
        public close(): void {
            /* Deliberately delay close delivery to exercise the race. */
        }
        public constructor() {
            super()
            sockets.push(this)
        }
    }
    vi.stubGlobal('WebSocket', TestSocket)
    let stopped = true
    const onStatus = vi.fn<(status: string) => void>()
    const runtime = new RuntimeSocket({
        isStopped: () => stopped,
        onStatus,
        onError: vi.fn<(message: string) => void>(),
        onEvent: vi.fn<(event: GameEventPayload) => void>(),
        onSnapshot: vi.fn<() => void>(),
        onWorldInit: vi.fn<() => void>(),
    })
    runtime.connect('Old hero')
    expect(sockets).toHaveLength(0)
    expect(onStatus).not.toHaveBeenCalled()
    stopped = false
    runtime.connect('Old hero')
    expect(sockets).toHaveLength(1)
    stopped = true
    runtime.close()
    sockets[0]!.dispatchEvent(new Event('open'))
    runtime.send({ type: 'chat', text: 'late' })
    expect(send).not.toHaveBeenCalled()
})

it('does not deliver snapshots or animation events before the authoritative world initialization', () => {
    const sockets: EventTarget[] = []
    class TestSocket extends EventTarget {
        public static readonly OPEN = 1
        public readonly readyState = TestSocket.OPEN
        public readonly send = vi.fn<(data: string) => void>()
        public close(): void {}
        public constructor() {
            super()
            sockets.push(this)
        }
    }
    vi.stubGlobal('WebSocket', TestSocket)
    const onSnapshot = vi.fn<(...args: unknown[]) => void>(),
        onEvent = vi.fn<(...args: unknown[]) => void>(),
        onWorldInit = vi.fn<RuntimeSocketHandlers['onWorldInit']>()
    const runtime = new RuntimeSocket({
        isStopped: () => false,
        onSnapshot,
        onEvent,
        onWorldInit,
        onError: vi.fn<(...args: unknown[]) => void>(),
        onStatus: vi.fn<(...args: unknown[]) => void>(),
    })
    runtime.connect('Hero')
    const receive = (message: unknown) =>
        sockets[0]!.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
    receive({ type: 'snapshot', snapshot: { characters: [] } })
    receive({ type: 'event', event: { kind: 'bell_activate', objectId: 'bell', eventId: 'old' } })
    expect(onSnapshot).not.toHaveBeenCalled()
    expect(onEvent).not.toHaveBeenCalled()
    const map = { id: 'map-2-2', asset: { url: '/world/maps/world/map-2-2.json', revision: 'a' } }
    const snapshot = worldFixture([characterFixture('hero')])
    const resumeToken = 'A'.repeat(43)
    const connectionToken = 'B'.repeat(43)
    receive({
        type: 'world_init',
        streamId: 1,
        seq: 0,
        protocolVersion: CONTRACT_PROTOCOL_VERSION,
        playerId: 'hero',
        snapshot,
        map,
        tickMs: 50,
        resumeToken,
        connectionToken,
    })
    expect(onWorldInit).toHaveBeenCalledOnce()
    const [delivered, reference] = onWorldInit.mock.calls[0]!
    expect(delivered.playerId).toBe('hero')
    expect(delivered.snapshot).toEqual(snapshot)
    expect(delivered.map).toEqual(map)
    expect(delivered.tickMs).toBe(50)
    expect(delivered.resumeToken === resumeToken).toBe(true)
    expect(delivered.connectionToken === connectionToken).toBe(true)
    expect(reference).toEqual({ streamId: 1, seq: 0 })
    receive({ type: 'snapshot', streamId: 1, seq: 1, snapshot })
    expect(onSnapshot).toHaveBeenCalledOnce()
    runtime.close()
})

it('resolves dynamic maps at the backend origin and static test maps at the frontend', () => {
    vi.stubEnv('VITE_BACKEND_WS_URL', 'wss://game.example.test/ws')
    expect(resolveWorldMapUrl('/world/maps/world/map-2-2.json')).toBe(
        'https://game.example.test/world/maps/world/map-2-2.json'
    )
    expect(resolveWorldMapUrl('/game/map/map1.json')).toBe(
        new URL('/game/map/map1.json', window.location.origin).href
    )
})
