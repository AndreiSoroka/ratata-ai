import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { BrowserNetworkReport } from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

import { joinSocial } from './social-helpers'

interface RecordLine {
    type: string
    at: string
    sessionId: string
    connectionId?: string
    characterId?: string
    browser?: BrowserNetworkReport[]
    ticks?: number
    bytes?: number
}

async function logRecords(file: string): Promise<RecordLine[]> {
    const data = await readFile(file, 'utf8')
    // The writer can be between the last JSON object and its newline.
    return data
        .split('\n')
        .slice(0, -1)
        .map((line) => JSON.parse(line) as RecordLine)
}

test('logs a delayed probe and long frames for the affected player alongside the server', async ({
    page,
    context,
}, info) => {
    test.setTimeout(90_000)
    const file = join(info.project.outputDir, 'network.jsonl')
    const slow = await context.newPage()
    await slow.addInitScript(() => {
        const send = WebSocket.prototype.send
        WebSocket.prototype.send = function (payload) {
            if (typeof payload === 'string' && payload.includes('"motion_ping"')) {
                setTimeout(() => {
                    if (this.readyState === WebSocket.OPEN) send.call(this, payload)
                }, 450)
            } else send.call(this, payload)
        }
    })
    const normalId = await joinSocial(page, 'network-fast')
    const delayedId = await joinSocial(slow, 'network-slow')
    await slow.evaluate(() => {
        let remaining = 8
        const timer = setInterval(() => {
            if (--remaining === 0) clearInterval(timer)
            requestAnimationFrame(() => {
                const end = performance.now() + 140
                // Simulate an expensive browser task on this client only.
                while (performance.now() < end) {
                    /* deliberate frame stall */
                }
            })
        }, 850)
    })
    await expect(async () => {
        const records = await logRecords(file)
        const delayed = records.find(
            (row) =>
                row.type === 'connection' &&
                row.characterId === delayedId &&
                row.browser?.some(
                    (report) =>
                        report.rttMaxMs >= 440 && report.frameMaxMs >= 120 && report.longFrames > 0
                )
        )
        expect(delayed).toBeDefined()
        const sameWindow = records.filter(
            (row) => row.sessionId === delayed!.sessionId && row.at === delayed!.at
        )
        const server = sameWindow.find((row) => row.type === 'server')
        expect(server?.ticks).toBeGreaterThan(0)
        const normal = sameWindow.find((row) => row.characterId === normalId)
        expect(normal?.bytes).toBeGreaterThan(0)
        expect(normal?.connectionId).not.toEqual(delayed!.connectionId)
        expect(
            records.some(
                (row) =>
                    row.characterId === normalId &&
                    row.browser?.some(
                        (report) => report.replies > 0 && report.fps > 0 && report.snapshots > 0
                    )
            )
        ).toBe(true)
    }).toPass({ timeout: 30_000 })
    await slow.close()
    await expect
        .poll(async () =>
            (await logRecords(file)).some(
                (row) => row.type === 'disconnect' && row.characterId === delayedId
            )
        )
        .toBe(true)
})
