import { writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { isAbsolute } from 'node:path'
import process from 'node:process'
import { setTimeout as wait } from 'node:timers/promises'

import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { recordWebGLErrors } from './webgl-frame'

function cpuTimes() {
    let total = 0
    let idle = 0
    for (const { times } of cpus()) {
        total += times.user + times.nice + times.sys + times.idle + times.irq
        idle += times.idle
    }
    return { total, idle }
}

async function measureCpu() {
    const before = cpuTimes()
    const start = Date.now()
    await wait(30_000)
    const end = Date.now()
    const after = cpuTimes()
    const total = after.total - before.total
    const idle = after.idle - before.idle
    if (total <= 0 || idle < 0 || idle > total) throw new Error('Invalid CPU counters')
    return { start, end, cpuPercent: Math.round(10_000 * (1 - idle / total)) / 100 }
}

function matchesRenderer(renderer: string, mode: 'gpu' | 'software') {
    if (mode === 'software') return /swiftshader/i.test(renderer)
    if (
        /swiftshader|warp|basic render|software|llvmpipe|softpipe|lavapipe|virtual|gdi generic|unknown/i.test(
            renderer
        )
    )
        return false
    // Generic ANGLE, Direct3D and WebGL descriptions alone cannot establish hardware use.
    return /geforce|quadro|nvidia (?:rtx|titan)|radeon|intel.*(?:graphics|iris|arc)|apple m\d|adreno|mali-/i.test(
        renderer
    )
}

async function join(page: Page, index: number) {
    await page.setViewportSize(
        index === 0 ? { width: 1280, height: 800 } : { width: 480, height: 360 }
    )
    await page.goto('/?test=1')
    await page.waitForFunction(() => Boolean(window.__ratataTest))
    await page.evaluate(
        (i) => window.__ratataTest!.join(`Probe ${i}`, i === 0 ? 'cleric' : 'ranger'),
        index
    )
    await page.waitForFunction(() => window.__ratataTest?.getState().mapReady === true)
}

async function inspect(page: Page) {
    return page.evaluate((city) => {
        const state = window.__ratataTest!.getState()
        const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-game-canvas]')
        const gl = canvas?.getContext('webgl2')
        const debug = gl?.getExtension('WEBGL_debug_renderer_info')
        const renderer: unknown = debug ? gl!.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null
        return {
            id: state.localPlayerId ?? '',
            renderer: typeof renderer === 'string' ? renderer : '',
            lost: gl?.isContextLost() !== false,
            ready: [
                !document.hidden,
                state.mapReady,
                state.connected,
                state.player?.alive,
                state.player?.id === state.localPlayerId,
                state.location?.id === city,
            ].every(Boolean),
        }
    }, CENTER_LOCATION_ID)
}

test('measures five live city players on the requested WebGL renderer', async ({
    browser,
    context,
}) => {
    test.setTimeout(300_000)
    const output = process.env['BENCH_SAMPLE']
    if (!output || !isAbsolute(output)) throw new Error('BENCH_SAMPLE must be an absolute path')
    const mode = process.env['BENCH_RENDERER']
    const errors: string[] = []
    const sample = {
        start: 0,
        end: 0,
        cpuPercent: 0,
        playerIds: [] as string[],
        renderers: [] as string[],
        errors,
        browserVersion: browser.version(),
    }
    const pages: Page[] = []
    const diagnostics: string[][] = []
    try {
        if (mode !== 'gpu' && mode !== 'software') throw new Error('Invalid BENCH_RENDERER')
        for (let i = 0; i < 5; i++) {
            const page = await context.newPage()
            pages.push(page)
            diagnostics.push(await recordWebGLErrors(page))
            await join(page, i)
            console.log(`[${mode}] player ${i + 1}/5 ready`)
        }
        const verify = async () => {
            const players = await Promise.all(pages.map(inspect))
            for (const [i, player] of players.entries()) {
                const label = `Player ${i + 1}`
                for (const error of diagnostics[i]!.splice(0)) errors.push(`${label}: ${error}`)
                if (!player.ready || !player.id) errors.push(`${label} is not active in the city`)
                if (player.lost) errors.push(`${label} has no live WebGL2 context`)
                if (!matchesRenderer(player.renderer, mode)) {
                    errors.push(`${label} expected ${mode}, got ${player.renderer || 'unknown'}`)
                }
            }
            const ids = players.map((player) => player.id)
            const renderers = players.map((player) => player.renderer)
            if (new Set(ids).size !== 5) errors.push('Expected five distinct players')
            if (new Set(renderers).size !== 1) errors.push('Renderers differ across tabs')
            if (sample.playerIds.length === 0) {
                sample.playerIds = ids
                sample.renderers = renderers
            } else {
                expect(ids).toEqual(sample.playerIds)
                expect(renderers).toEqual(sample.renderers)
            }
        }
        await verify()
        if (errors.length === 0) {
            console.log(`[${mode}] ${sample.renderers[0]}, warming up for 15 s`)
            await wait(15_000)
            await verify()
        }
        if (errors.length === 0) {
            console.log(`[${mode}] measuring for 30 s`)
            Object.assign(sample, await measureCpu())
            await verify()
            console.log(`[${mode}] system CPU ${sample.cpuPercent}%`)
        }
    } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
    } finally {
        for (const [i, messages] of diagnostics.entries()) {
            for (const error of messages) errors.push(`Player ${i + 1}: ${error}`)
        }
        writeFileSync(output, JSON.stringify(sample, null, 2))
    }
    expect(errors).toEqual([])
})
