import { defineConfig, devices } from '@playwright/test'

import { debugTestSeed } from './e2e/debug-world-seed'

const host = process.env.RATATA_DEBUG_TEST_HOST ?? '127.0.0.1'
const corpsesOnly = process.env.RATATA_DEBUG_CORPSES_ONLY === '1'

export default defineConfig({
    testDir: './e2e',
    testMatch: corpsesOnly ? '**/dungeon-corpses.spec.ts' : '**/debug-world*.spec.ts',
    timeout: 120_000,
    workers: 1,
    outputDir: corpsesOnly ? 'test-results/debug-corpses' : 'test-results/debug-world',
    use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${host}:4173`,
        headless: true,
    },
    webServer: {
        command: 'bun run --cwd ../.. debug:start',
        env: {
            GAME_DEBUG_LOOT_SEED: debugTestSeed,
            GAME_AI_SETTINGS_PORT: process.env.GAME_AI_SETTINGS_PORT ?? '6502',
        },
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: false,
    },
})
