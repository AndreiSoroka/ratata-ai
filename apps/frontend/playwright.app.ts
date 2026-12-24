import { resolve } from 'node:path'
import process from 'node:process'

import { defineConfig, devices } from '@playwright/test'

import { russianGameStorageState } from './e2e/game-locale-fixture'

interface AppPlaywrightOptions {
    graveOnly?: boolean
    portOffset?: number
    graveViewport?: 'desktop' | 'mobile'
    networkLogFile?: string
}

/** Share browser/server settings while destructive source-lifecycle tests get a fresh world. */
export function createAppPlaywrightConfig(options: AppPlaywrightOptions = {}) {
    const graveOnly = options.graveOnly ?? false
    const offset = options.portOffset ?? 0
    const backendPort = readPortEnv('E2E_BACKEND_PORT', 3500, offset)
    const adminPort = readPortEnv('E2E_ADMIN_PORT', 4500, offset)
    const frontendPort = readPortEnv('E2E_FRONTEND_PORT', 5500, offset)
    const settingsPort = readPortEnv('E2E_SETTINGS_PORT', 6500, offset)
    const adminUiPort = readPortEnv('E2E_ADMIN_UI_PORT', 7500, offset)
    const baseURL = `http://127.0.0.1:${String(frontendPort)}`
    const settingsApi = `http://127.0.0.1:${String(settingsPort)}/`
    const settingsUrl = `http://127.0.0.1:${String(adminUiPort)}/`
    const phase = graveOnly
        ? `graves${options.graveViewport === undefined ? '' : `-${options.graveViewport}`}`
        : appPhase()
    const projects = browserProjects()
    return defineConfig({
        testDir: './e2e',
        testMatch: graveOnly ? '**/grave-interaction.spec.ts' : '**/*.spec.ts',
        testIgnore: graveOnly
            ? '**/*.visual.spec.ts'
            : [
                  '**/*.visual.spec.ts',
                  '**/grave-interaction.spec.ts',
                  '**/debug-world*.spec.ts',
                  '**/dungeon-corpses.spec.ts',
              ],
        ...(options.graveViewport === undefined
            ? {}
            : { grep: new RegExp(`\\(${options.graveViewport}\\)$`) }),
        timeout: 30_000,
        expect: { timeout: 5_000 },
        forbidOnly: Boolean(process.env.CI),
        retries: process.env.CI ? 2 : 0,
        // Sequential WebGL pages avoid competing software renderers during cold startup.
        workers: 1,
        metadata: { settingsUrl, settingsApi },
        outputDir: `test-results/${phase}`,
        reporter: [['html', { outputFolder: `playwright-report/${phase}`, open: 'never' }]],
        use: {
            actionTimeout: 0,
            baseURL,
            trace: 'on-first-retry',
            headless: true,
            storageState: russianGameStorageState(baseURL),
        },
        // Grave lifecycle covers desktop/mobile Chromium once in its own fresh world.
        projects: graveOnly ? projects.slice(0, 1) : projects,
        webServer: [
            {
                // No watch: a source/test-file write must not reset an ongoing test world.
                command: 'bun run --cwd ../backend start:e2e',
                env: {
                    ...backendEnvironment(graveOnly),
                    GAME_NETWORK_LOG_FILE:
                        options.networkLogFile ?? resolve('test-results', phase, 'network.jsonl'),
                    PORT: String(backendPort),
                    GAME_LOCAL_ADMIN_PORT: String(adminPort),
                    GAME_LOCAL_ADMIN_ORIGIN: `http://127.0.0.1:${String(frontendPort)}`,
                    GAME_AI_SETTINGS_PORT: String(settingsPort),
                    GAME_ADMIN_UI_PORT: String(adminUiPort),
                },
                port: backendPort,
                reuseExistingServer: false,
            },
            {
                command: `bun run --cwd ../.. dev:admin --local-only --admin-port ${String(adminUiPort)}`,
                env: { GAME_AI_SETTINGS_PORT: String(settingsPort) },
                port: adminUiPort,
                reuseExistingServer: false,
            },
            {
                command: `bun run dev -- --port ${String(frontendPort)}`,
                env: frontendEnvironment(backendPort, settingsUrl),
                port: frontendPort,
                reuseExistingServer: false,
            },
        ],
    })
}

function frontendEnvironment(backendPort: number, settingsUrl: string) {
    return {
        VITE_GAME_AUDIO_MUTED: '1',
        VITE_BACKEND_WS_URL: `ws://127.0.0.1:${String(backendPort)}/ws`,
        VITE_NPC_AI_SETTINGS_URL: settingsUrl,
    }
}

function backendEnvironment(graveOnly: boolean): Record<string, string> {
    // Ordinary UI cases start with an active bell. Story cases can override the world seed.
    return {
        GAME_SPEECH_TRANSLATION: process.env['E2E_REAL_TRANSLATION'] === '1' ? '1' : '0',
        // The two grave parties need live guards at western and southern descents.
        GAME_WORLD_SEED:
            process.env['GAME_WORLD_SEED'] ??
            (graveOnly ? 'grave-lifecycle-19' : 'fortifications-browser-2026'),
        E2E_BOARD_DELIVERY: process.env['E2E_BOARD_DELIVERY'] ?? '0',
        E2E_BELL_DELIVERY: process.env['E2E_BELL_DELIVERY'] ?? '0',
    }
}

function readPortEnv(name: string, fallback: number, offset: number): number {
    const raw = process.env[name]
    const port = (raw === undefined || raw.length === 0 ? fallback : Number(raw)) + offset
    if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
        throw new Error(`Invalid ${name} with offset ${String(offset)}: ${String(raw ?? fallback)}`)
    }
    return port
}

/** Sequential browser runs each own a fresh finite world and keep separate evidence. */
function appPhase(): string {
    const browser = process.env['E2E_BROWSER']
    if (browser === undefined || browser.length === 0) return 'app'
    if (!['chromium', 'firefox', 'webkit'].includes(browser)) {
        throw new Error(`Invalid E2E_BROWSER: ${browser}`)
    }
    return `app-${browser}`
}

function browserProjects() {
    return [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--mute-audio'] } },
        },
        {
            name: 'firefox',
            default: false,
            use: {
                ...devices['Desktop Firefox'],
                launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } },
            },
        },
        { name: 'webkit', default: false, use: { ...devices['Desktop Safari'] } },
    ]
}
