import assert from 'node:assert/strict'
import test from 'node:test'

import { summarizeNetwork } from './five-players-metrics.mjs'
import { renderReport } from './five-players-report.mjs'

const playerIds = ['b', 'a', 'd', 'c', 'e']
const range = { start: 5_000, end: 22_000, playerIds }
const iso = (ms) => new Date(ms).toISOString()

function interval(end, durationMs = 5_000) {
    const shared = { at: iso(end), durationMs, sessionId: 'session' }
    return [
        {
            ...shared,
            type: 'server',
            connections: 5,
            ticks: 100,
            tickAvgMs: 10,
            tickMaxMs: 30,
            cpuPercent: 20,
        },
        ...[...playerIds].sort().map((characterId) => ({
            ...shared,
            type: 'connection',
            characterId,
            connectionId: 'socket-' + characterId,
            snapshots: 98,
            queued: 1,
            skipped: 2,
            dropped: 0,
            browser: [],
        })),
    ]
}

function report(at, overrides = {}) {
    return {
        receivedAt: iso(at),
        durationMs: 5000,
        hidden: false,
        mapLoading: false,
        fps: 30,
        replies: 2,
        rttAvgMs: 50,
        snapshots: 20,
        gapAvgMs: 100,
        ...overrides,
    }
}

test('weights full server and browser intervals independently in page order', () => {
    const first = interval(10_000)
    const second = interval(20_000, 10_000)
    const tail = interval(25_000)
    Object.assign(second[0], {
        ticks: 50,
        tickAvgMs: 40,
        tickMaxMs: 80,
        cpuPercent: 80,
    })
    first[2].browser = [report(9_000, { fps: 120 }), report(10_000)]
    second[2].browser = [
        report(4_000, { hidden: true }),
        report(20_000, { mapLoading: true }),
    ]
    tail[2].browser = [
        report(22_000, {
            durationMs: 10_000,
            fps: 15,
            replies: 6,
            rttAvgMs: 10,
            snapshots: 5,
            gapAvgMs: 200,
        }),
        report(24_000),
    ]
    const summary = summarizeNetwork(
        [...interval(5_000), ...first, ...second, ...tail],
        range
    )
    const { clients, ...server } = summary
    assert.deepEqual(server, {
        windows: 2,
        durationMs: 15_000,
        ticks: 150,
        hz: 10,
        tickAvgMs: 20,
        tickMaxMs: 80,
        serverCpuPercent: 60,
        errors: [],
    })
    assert.deepEqual(
        clients.map(({ id }) => id),
        playerIds
    )
    assert.deepEqual(clients[0], {
        id: 'b',
        fps: 20,
        rttMs: 20,
        gapMs: 120,
        skipped: 4,
        queued: 2,
        dropped: 0,
        snapshots: 196,
    })
})

test('keeps sparse browser telemetry without inventing latency or frame data', () => {
    const rows = interval(10_000)
    rows[2].browser = [report(10_000, { fps: 0.1, replies: 0, snapshots: 0 })]
    const { clients, errors } = summarizeNetwork(rows, range)
    assert.deepEqual(errors, [])
    assert.equal(clients[0].fps, 0.1)
    assert.equal(clients[0].rttMs, null)
    assert.equal(clients[0].gapMs, null)
    assert.equal(clients[1].fps, null)
})

test('counts visible intervals without frames and invalidates a tab hidden mid-run', () => {
    const rows = interval(15_000)
    rows[2].browser = [report(10_000), report(15_000, { fps: 0 })]
    assert.equal(summarizeNetwork(rows, range).clients[0].fps, 15)
    rows[2].browser.push(report(16_000, { hidden: true }))
    assert.match(summarizeNetwork(rows, range).errors[0], /Hidden browser tab/)
})

test('rejects missing windows, broken joins, disconnections and stale connections', () => {
    const complete = interval(10_000)
    const next = interval(15_000)
    next[1].connectionId = 'new-socket'
    for (const rows of [
        [],
        interval(7_000),
        complete.slice(0, -1),
        [...complete, ...next],
        [...complete, { ...complete[1], type: 'disconnect', at: iso(21_000) }],
        [
            ...complete.slice(0, -1),
            { ...complete.at(-1), characterId: 'stranger' },
        ],
        [...complete.slice(0, -1), { ...complete.at(-1), sessionId: 'old' }],
    ]) {
        assert.ok(summarizeNetwork(rows, range).errors.length)
    }
})

test('excludes wrong renderers and reports missing FPS for an incomplete group', () => {
    const records = interval(10_000)
    for (const row of records.slice(1, 5)) row.browser = [report(10_000)]
    const sample = {
        number: 1,
        mode: 'gpu',
        cpuPercent: 50,
        browserVersion: 'Chromium',
        renderers: ['RTX'],
        devices: [],
        errors: [],
        network: summarizeNetwork(records, range),
    }
    const rejected = { number: 2, mode: 'gpu', errors: ['Got SwiftShader'] }
    const output = renderReport({ seed: 'test', runs: [sample, rejected] })
    assert.ok(output.includes('| GPU | 1/2 | 20,0 | 10,0 | 50,0 | 30,0 | — |'))
    assert.ok(output.includes('Got SwiftShader'))
})
