import { CONTRACT_PROTOCOL_VERSION } from '@my-game-ratata/contracts'
import { vi } from 'vitest'

import { characterFixture, worldFixture } from '../testing/characterFixture'
import { RuntimeSocket } from './runtimeSocket'
import type { RuntimeSocketHandlers } from './runtimeSocketMessages'

export function socketFixture(resumeIdentity?: RuntimeSocketHandlers['resumeIdentity']) {
    const sockets: TestSocket[] = []
    class TestSocket extends EventTarget {
        public static readonly OPEN = 1
        public readonly readyState = TestSocket.OPEN
        public readonly send = vi.fn<(data: string) => void>()
        public readonly close = vi.fn<(code?: number) => void>()
        public constructor() {
            super()
            sockets.push(this)
        }
        public receive(message: unknown): void {
            this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
        }
    }
    vi.stubGlobal('WebSocket', TestSocket)
    const handlers = {
        isStopped: () => false,
        resumeIdentity,
        onError: vi.fn<RuntimeSocketHandlers['onError']>(),
        onDisconnected: vi.fn<() => void>(),
        onEvent: vi.fn<() => void>(),
        onSnapshot: vi.fn<() => void>(),
        onStatus: vi.fn<RuntimeSocketHandlers['onStatus']>(),
        onWorldInit: vi.fn<RuntimeSocketHandlers['onWorldInit']>(),
    }
    return { runtime: new RuntimeSocket(handlers), sockets, ...handlers }
}

export const identity = { playerId: 'hero', serverEpoch: 'world-a' }
export const initial = {
    type: 'world_init',
    protocolVersion: CONTRACT_PROTOCOL_VERSION,
    streamId: 1,
    seq: 0,
    playerId: identity.playerId,
    snapshot: { ...worldFixture([characterFixture('hero')]), serverEpoch: identity.serverEpoch },
}
