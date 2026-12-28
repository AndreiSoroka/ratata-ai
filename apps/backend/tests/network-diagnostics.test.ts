import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
    BrowserNetworkReport,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { parseClientMessage } from '../src/game/messages'
import {
    requestSnapshotResync,
    type RoomSocket,
    send,
    sendSnapshot,
} from '../src/game/roomMessaging'
import { connectionMetrics } from '../src/network/connectionMetrics'
import { NetworkDiagnostics } from '../src/network/networkDiagnostics'
import { NetworkLog } from '../src/network/networkLog'

const report: BrowserNetworkReport = {
    hidden: false,
    mapLoading: false,
    durationMs: 5000,
    replies: 4,
    rttAvgMs: 250,
    rttMaxMs: 600,
    jitterMaxMs: 400,
    unanswered: 1,
    snapshots: 98,
    gapAvgMs: 51,
    gapMaxMs: 250,
    fps: 48,
    frameMaxMs: 120,
    longFrames: 2,
}

it('keeps only bounded measurements, even when the probe includes extra fields', () => {
    const ping = { type: 'motion_ping', id: 1 }
    const parse = (extra: object) =>
        parseClientMessage(
            JSON.stringify({
                ...ping,
                diagnostics: { ...report, ...extra },
            })
        ).message
    expect(
        parse({ token: 'secret', characterId: 'impostor', chat: 'message' })
    ).toEqual({ ...ping, diagnostics: report })
    const motion = {
        inputConfirmedMaxMs: 42,
        inputDrawnMaxMs: 58,
        stopReplyMaxMs: 94,
        stopCorrectionMaxPx: 2.5,
    }
    expect(parse({ ...motion, position: { x: 8 } })).toEqual({
        ...ping,
        diagnostics: { ...report, ...motion },
    })
    for (const extra of [
        { fps: -1 },
        { gapMaxMs: 1e15 },
        { hidden: 0 },
        { replies: {} },
        { longFrames: null },
        { inputDrawnMaxMs: -1 },
        { stopCorrectionMaxPx: 'secret' },
    ]) {
        expect(parse(extra)).toEqual(ping)
    }
})

function socket(socketId: string) {
    const getBufferedAmount = vi.fn(() => 0)
    const send = vi.fn(() => 1)
    return {
        ws: {
            data: { socketId },
            getBufferedAmount,
            send,
        } as unknown as RoomSocket,
        send,
        getBufferedAmount,
    }
}

it('correlates slow and healthy peers, tracks congestion and records pause separately', () => {
    const rows: object[] = []
    const network = new NetworkDiagnostics({
        write: (entry) => rows.push(entry),
        dropped: 0,
    })
    const start = performance.now()
    const first = socket('first')
    const second = socket('second')
    network.open(first.ws)
    network.open(second.ws)
    const build = vi.fn((): WorldSnapshot => ({
        tick: 2,
        serverTime: 50,
        characters: [],
        chests: [],
        items: [],
    }))
    sendSnapshot(first.ws, build)
    first.getBufferedAmount.mockReturnValue(4000)
    sendSnapshot(first.ws, build)
    expect(build).toHaveBeenCalledOnce()
    first.getBufferedAmount.mockReturnValue(0)
    first.send.mockReturnValueOnce(0).mockReturnValueOnce(-1)
    sendSnapshot(first.ws, build)
    sendSnapshot(first.ws, build)
    requestSnapshotResync(first.ws, 100)
    requestSnapshotResync(first.ws, 101)
    send(second.ws, {
        type: 'event',
        serverTime: 100,
        event: {
            kind: 'notice',
            actorId: 'second',
            text: 'private message',
        },
    })
    connectionMetrics(first.ws)?.observeBrowser(report)
    connectionMetrics(first.ws)?.suppressed('idle')
    connectionMetrics(first.ws)?.suppressed('motion')
    network.tick(start, start + 10, false)
    network.tick(start + 450, start + 525, false)
    network.tick(start + 1000, start + 1005, true)
    expect(rows).toEqual([])
    network.tick(start + 5000, start + 5010, false)
    expect(rows[0]).toMatchObject({
        type: 'server',
        ticks: 3,
        pausedTicks: 1,
        tickMaxMs: 75,
        delayMaxMs: 400,
        connections: 2,
    })
    expect(rows[1]).toMatchObject({
        type: 'connection',
        connectionId: 'first',
        snapshots: 2,
        skipped: 2,
        suppressedIdle: 1,
        suppressedMotion: 1,
        queued: 1,
        dropped: 1,
        bufferedMaxBytes: 4000,
        resyncs: 1,
        browser: [report],
    })
    expect(rows[2]).toMatchObject({
        connectionId: 'second',
        skipped: 0,
        queued: 0,
        browser: [],
    })
    expect(JSON.stringify(rows)).not.toContain('private message')
    expect(JSON.stringify(rows)).not.toContain('characters')
    network.close(first.ws, 1001)
    expect(rows[3]).toMatchObject({
        type: 'disconnect',
        closeCode: 1001,
        connectionId: 'first',
        skipped: 0,
        browser: [],
    })
    expect(connectionMetrics(first.ws)).toBeUndefined()
    network.stop()
    expect(rows.at(-1)).toMatchObject({
        type: 'disconnect',
        connectionId: 'second',
        shutdown: true,
    })
    expect(connectionMetrics(second.ws)).toBeUndefined()
})

it('rotates complete UTF-8 lines across restarts, keeping the five latest files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'network-rotation-'))
    const path = join(dir, 'network.jsonl')
    try {
        const first = new NetworkLog(path, 20)
        const entry = (i: number) => ({ id: i, x: 'я' })
        for (let i = 0; i < 4; i++) {
            first.write(entry(i))
        }
        await first.flush()
        const second = new NetworkLog(path, 20)
        for (let i = 4; i < 8; i++) {
            second.write(entry(i))
        }
        await second.flush()
        expect(await readdir(dir)).toHaveLength(5)
        for (let i = 0; i < 5; i++) {
            const file = i === 0 ? path : path + '.' + String(i)
            const line = await readFile(file, 'utf8')
            expect(Buffer.byteLength(line)).toBeLessThanOrEqual(20)
            expect(line).toBe(JSON.stringify(entry(7 - i)) + '\n')
        }
    } finally {
        await rm(dir, { recursive: true, force: true })
    }
})

it('bounds outstanding writes, drops oversized entries and recovers after I/O errors', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'network-pressure-'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
        const file = join(dir, 'test.jsonl')
        const log = new NetworkLog(file, 32, 1)
        log.write({ first: true })
        log.write({ excess: true })
        await log.flush()
        log.write({ oversized: 'x'.repeat(100) })
        await log.flush()
        log.write({ last: true })
        await log.flush()
        expect(log.dropped).toBe(2)
        expect(await readFile(file, 'utf8')).toBe(
            '{"first":true}\n{"last":true}\n'
        )
        const blocked = new NetworkLog(join(file, 'cannot-open'))
        blocked.write({ test: true })
        await blocked.flush()
        expect(blocked.dropped).toBe(1)
        expect(warn).toHaveBeenCalledOnce()
    } finally {
        warn.mockRestore()
        await rm(dir, { recursive: true, force: true })
    }
})
