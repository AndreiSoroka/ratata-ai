import { afterEach, expect, it, vi } from 'vitest'

import { resolveBackendHttpUrl, resolveBackendWebSocketUrl } from './backendUrl'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

it.each([
    ['http://127.0.0.1:4173', undefined, 'ws://127.0.0.1:3000/ws', 'http://127.0.0.1:3000'],
    ['http://192.168.1.10:4200', '3100', 'ws://192.168.1.10:3100/ws', 'http://192.168.1.10:3100'],
    ['https://[::1]:4200', '3100', 'wss://[::1]:3100/ws', 'https://[::1]:3100'],
])('uses the game host at %s and backend port %s', (page, port, wsUrl, httpOrigin) => {
    vi.stubGlobal('window', { location: new URL(page) })
    vi.stubEnv('VITE_BACKEND_WS_URL', undefined)
    vi.stubEnv('VITE_BACKEND_PORT', port)

    expect(resolveBackendWebSocketUrl()).toBe(wsUrl)
    expect(resolveBackendHttpUrl('/ready').href).toBe(`${httpOrigin}/ready`)
})

it('gives an explicit WebSocket URL priority over the launcher port', () => {
    vi.stubGlobal('window', { location: new URL('http://127.0.0.1:4200') })
    vi.stubEnv('VITE_BACKEND_WS_URL', 'wss://game.example.test:3200/ws')
    vi.stubEnv('VITE_BACKEND_PORT', '3100')

    expect(resolveBackendWebSocketUrl()).toBe('wss://game.example.test:3200/ws')
    expect(resolveBackendHttpUrl('/ready').href).toBe('https://game.example.test:3200/ready')
})
