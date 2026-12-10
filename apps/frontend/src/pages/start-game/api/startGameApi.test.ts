import { afterEach, expect, it, vi } from 'vitest'

import { advancedSettingsUrl } from './startGameApi'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

it.each([
    ['localhost', undefined, 'http://127.0.0.1:4174/'],
    ['127.0.0.1', 'http://localhost:6500/', 'http://localhost:6500/'],
    ['localhost', 'https://127.0.0.1:4174/', undefined],
    ['localhost', 'http://settings.example.test/', undefined],
    ['localhost', 'invalid', undefined],
    ['game.example.test', undefined, undefined],
])('resolves advanced settings for host %s and override %s', (hostname, override, expected) => {
    vi.stubGlobal('window', { location: { hostname } })
    vi.stubEnv('VITE_NPC_AI_SETTINGS_URL', override)

    expect(advancedSettingsUrl()).toBe(expected)
})
