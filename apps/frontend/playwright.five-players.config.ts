import { resolve } from 'node:path'

import { defineConfig, devices } from '@playwright/test'

import { createAppPlaywrightConfig } from './playwright.app'

const renderer = process.env.BENCH_RENDERER
if (renderer !== 'gpu' && renderer !== 'software') {
    throw new Error('Use bun run benchmark:five-players to select a renderer')
}

const grave = process.env.BENCH_GRAVE === '1'
const output = process.env.BENCH_DIR ?? resolve('test-results', 'five-players', 'grave')
const base = createAppPlaywrightConfig({
    graveOnly: grave,
    ...(grave ? { graveViewport: 'desktop' } : {}),
    portOffset: 2,
    networkLogFile: resolve(output, 'network.jsonl'),
})

// A dedicated entry point keeps this workload out of normal E2E and CI runs.
export default defineConfig({
    ...base,
    testMatch: grave ? '**/grave-interaction.spec.ts' : '**/five-players.benchmark.ts',
    outputDir: resolve(output, 'playwright'),
    reporter: 'list',
    retries: 0,
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                launchOptions: {
                    args: [
                        '--mute-audio',
                        ...(renderer === 'gpu'
                            ? ['--enable-gpu']
                            : ['--use-angle=swiftshader-webgl']),
                        ...(grave ? ['--disable-software-rasterizer'] : []),
                    ],
                    ...(grave ? { ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] } : {}),
                },
            },
        },
    ],
})
