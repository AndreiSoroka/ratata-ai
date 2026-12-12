import { defineConfig, devices } from '@playwright/test'

import { debugTestSeed } from './e2e/debug-world-seed'
import { russianGameStorageState } from './e2e/game-locale-fixture'

const host = process.env.RATATA_DEBUG_TEST_HOST ?? '127.0.0.1'
const frontendPort = 4173
const baseURL = `http://${host}:${frontendPort}`
const binding = host === '127.0.0.1' || host === 'localhost' ? '--local-only' : '--host 0.0.0.0'
const corpsesOnly = process.env.RATATA_DEBUG_CORPSES_ONLY === '1'

export default defineConfig({
    testDir: './e2e',
    testMatch: corpsesOnly ? '**/dungeon-corpses.spec.ts' : '**/debug-world*.spec.ts',
    timeout: 120_000,
    workers: 1,
    outputDir: corpsesOnly ? 'test-results/debug-corpses' : 'test-results/debug-world',
    use: {
        ...devices['Desktop Chrome'],
        baseURL,
        headless: true,
        storageState: russianGameStorageState(baseURL),
    },
    webServer: {
        command: `bun run --cwd ../.. start --debug ${binding} --backend-port 3000 --frontend-port ${frontendPort}`,
        env: {
            GAME_DEBUG_LOOT_SEED: debugTestSeed,
            GAME_AI_SETTINGS_PORT: process.env.GAME_AI_SETTINGS_PORT ?? '6502',
            GAME_ADMIN_UI_PORT: process.env.GAME_ADMIN_UI_PORT ?? '7502',
        },
        url: `http://127.0.0.1:${frontendPort}`,
        reuseExistingServer: false,
    },
})
