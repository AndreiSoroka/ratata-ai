import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { summarizeNetwork } from './five-players-metrics.mjs'
import { renderReport } from './five-players-report.mjs'

const frontend = fileURLToPath(new URL('../apps/frontend/', import.meta.url))
const playwright = createRequire(join(frontend, 'package.json')).resolve(
    '@playwright/test/cli'
)
const seed = 'grave-lifecycle-19'
const {
    values: { renderer },
} = parseArgs({ options: { renderer: { type: 'string' } } })
if (renderer !== undefined && !['gpu', 'software'].includes(renderer)) {
    throw new Error('Expected --renderer=gpu or --renderer=software')
}
const modes = renderer
    ? [renderer, renderer]
    : ['gpu', 'software', 'gpu', 'software']
const directory = join(
    frontend,
    'test-results',
    'five-players',
    new Date().toISOString().replaceAll(':', '-')
)

// Whole-adapter counters are optional. Never infer the WebGL driver from GPU load.
function monitorNvidia() {
    const samples = []
    const monitor = spawn(
        'nvidia-smi',
        [
            '--query-gpu=index,name,utilization.gpu,memory.used',
            '--format=csv,noheader,nounits',
            '-l',
            '1',
        ],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    )
    monitor.on('error', () => {}) // No NVIDIA tools on this host.
    createInterface({ input: monitor.stdout }).on('line', (line) => {
        const [index, name, usage, memory] = line
            .split(',')
            .map((s) => s.trim())
        if (!/^\d+$/.test(index) || !name) return
        samples.push({
            at: Date.now(),
            index,
            name,
            usage: Number(usage),
            memory: Number(memory),
        })
    })
    return {
        stop: () => monitor.kill(),
        during(start, end) {
            const devices = new Map()
            for (const sample of samples) {
                if (sample.at < start || sample.at > end) continue
                const { index, name, usage, memory } = sample
                if (!devices.has(index))
                    devices.set(index, { index, name, usage: [], memory: [] })
                const device = devices.get(index)
                if (Number.isFinite(usage)) device.usage.push(usage)
                if (Number.isFinite(memory)) device.memory.push(memory)
            }
            return Array.from(
                devices.values(),
                ({ index, name, usage, memory }) => ({
                    index,
                    name,
                    samples: usage.length,
                    gpuPercent: usage.length
                        ? usage.reduce((n, v) => n + v, 0) / usage.length
                        : null,
                    peakMiB: memory.length ? Math.max(...memory) : null,
                })
            )
        },
    }
}

async function run(mode, number) {
    const dir = join(directory, `${number}-${mode}`)
    await mkdir(dir, { recursive: true })
    const sample = join(dir, 'sample.json')
    const monitor = monitorNvidia()
    const result = { number, mode, errors: [] }
    try {
        const child = spawn(
            process.execPath,
            [
                playwright,
                'test',
                '--config',
                'playwright.five-players.config.ts',
            ],
            {
                cwd: frontend,
                stdio: 'inherit',
                windowsHide: true,
                env: {
                    ...process.env,
                    GAME_WORLD_SEED: seed,
                    E2E_BELL_DELIVERY: '0',
                    E2E_BOARD_DELIVERY: '0',
                    E2E_REAL_TRANSLATION: '0',
                    BENCH_DIR: dir,
                    BENCH_SAMPLE: sample,
                    BENCH_RENDERER: mode,
                    BENCH_GRAVE: '0',
                },
            }
        )
        const [status] = await once(child, 'close')
        if (status !== 0) result.errors.push(`Playwright exit ${status}`)
        const measured = JSON.parse(await readFile(sample, 'utf8'))
        Object.assign(result, measured, {
            errors: [...result.errors, ...measured.errors],
        })
        if (result.errors.length === 0) {
            const log = await readFile(join(dir, 'network.jsonl'), 'utf8')
            const { errors, ...network } = summarizeNetwork(
                log
                    .trim()
                    .split(/\r?\n/)
                    .map((line) => JSON.parse(line)),
                measured
            )
            result.network = network
            result.errors.push(...errors)
            result.devices = monitor.during(measured.start, measured.end)
        }
    } catch (error) {
        result.errors.push(error.message)
    } finally {
        monitor.stop()
    }
    return result
}

const report = { seed, runs: [] }
console.log(`Five-player benchmark: ${directory}`)
for (const mode of modes) {
    const result = await run(mode, report.runs.length + 1)
    report.runs.push(result)
    if (result.errors.length > 0) {
        console.error(`Invalid ${mode} run`, result.errors)
        process.exitCode = 1
    }
    await writeFile(
        join(directory, 'results.json'),
        JSON.stringify(report, null, 2) + '\n'
    )
    await writeFile(join(directory, 'report.md'), renderReport(report))
}
console.log(renderReport(report))
