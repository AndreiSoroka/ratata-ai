const counters = ['skipped', 'queued', 'dropped', 'snapshots']
const validId = (id) => typeof id === 'string' && id.trim().length > 0
const valid = (value) => Number.isFinite(value) && value >= 0
const count = (value) => Number.isSafeInteger(value) && value >= 0
const sum = (rows, key) =>
    rows.reduce((n, row) => n + (valid(row[key]) ? row[key] : 0), 0)

function average(rows, key, weight) {
    let total = 0
    let samples = 0
    for (const row of rows) {
        if (valid(row[key]) && valid(row[weight]) && row[weight] > 0) {
            total += row[key] * row[weight]
            samples += row[weight]
        }
    }
    return samples ? total / samples : null
}

function inside(at, duration, start, end) {
    const time = Date.parse(at)
    return (
        valid(duration) &&
        duration > 0 &&
        time - duration >= start &&
        time <= end
    )
}

function summarizeClient(id, windows, rows, start, end, errors) {
    const samples = windows.flatMap(({ connections }) =>
        connections.filter((row) => row.characterId === id)
    )
    const socket = samples[0]?.connectionId
    if (
        !validId(socket) ||
        samples.some((row) => row.connectionId !== socket)
    ) {
        errors.add(`Missing or changed connection for ${id}`)
    }
    if (samples.some((row) => counters.some((key) => !count(row[key])))) {
        errors.add(`Invalid counters for ${id}`)
    }
    // Browser intervals are independent. A report can arrive in a partial final server window.
    const telemetry = rows
        .filter((row) => row.characterId === id && row.connectionId === socket)
        .flatMap((row) => row.browser ?? [])
    if (
        samples.some((row) => row.hidden) ||
        telemetry.some((report) => {
            const time = Date.parse(report.receivedAt)
            return report.hidden && time >= start && time <= end
        })
    ) {
        errors.add(`Hidden browser tab for ${id}`)
    }
    const reports = telemetry.filter(
        (report) =>
            report?.hidden === false &&
            report.mapLoading === false &&
            inside(report.receivedAt, report.durationMs, start, end)
    )
    return {
        id,
        fps: average(reports, 'fps', 'durationMs'),
        rttMs: average(reports, 'rttAvgMs', 'replies'),
        gapMs: average(
            reports.filter((row) => row.gapAvgMs > 0),
            'gapAvgMs',
            'snapshots'
        ),
        skipped: sum(samples, 'skipped'),
        queued: sum(samples, 'queued'),
        dropped: sum(samples, 'dropped'),
        snapshots: sum(samples, 'snapshots'),
    }
}

function validateWindow({ server, connections }, ids, errors) {
    const sockets = new Set(connections.map((row) => row.connectionId))
    if (
        server.connections !== ids.length ||
        sockets.size !== ids.length ||
        connections.length !== ids.length ||
        ids.some((id) => !connections.some((row) => row.characterId === id))
    ) {
        errors.add(`Incomplete or mismatched connections at ${server.at}`)
    }
    if (
        server.paused ||
        server.pausedTicks > 0 ||
        server.logDropped > 0 ||
        !count(server.ticks) ||
        server.ticks === 0 ||
        ![server.cpuPercent, server.tickAvgMs, server.tickMaxMs].every(valid)
    ) {
        errors.add(`Invalid or paused server window at ${server.at}`)
    }
}

export function summarizeNetwork(rows, { start, end, playerIds }) {
    const errors = new Set()
    if (
        playerIds.length !== 5 ||
        new Set(playerIds).size !== 5 ||
        !playerIds.every(validId)
    ) {
        errors.add('Expected five different player IDs')
    }
    const sessions = new Set(rows.map((row) => row.sessionId))
    if (sessions.size !== 1 || !validId(rows[0]?.sessionId)) {
        errors.add('Expected a single server session')
    }
    const servers = rows.filter(
        (row) =>
            row.type === 'server' && inside(row.at, row.durationMs, start, end)
    )
    if (!servers.length) errors.add('No full server windows')
    if (new Set(servers.map((row) => row.at)).size !== servers.length) {
        errors.add('Duplicate server windows')
    }
    for (const row of rows) {
        const time = Date.parse(row.at)
        if (row.type === 'disconnect' && time >= start && time <= end) {
            errors.add(`Disconnected during measurement: ${row.characterId}`)
        }
    }
    const windows = servers.map((server) => ({
        server,
        connections: rows.filter(
            (row) => row.type === 'connection' && row.at === server.at
        ),
    }))
    for (const window of windows) validateWindow(window, playerIds, errors)
    const clients = playerIds.map((id) =>
        summarizeClient(id, windows, rows, start, end, errors)
    )
    const durationMs = sum(servers, 'durationMs')
    const ticks = sum(servers, 'ticks')
    return {
        windows: servers.length,
        durationMs,
        ticks,
        hz: durationMs ? (1000 * ticks) / durationMs : null,
        tickAvgMs: average(servers, 'tickAvgMs', 'ticks'),
        tickMaxMs: servers.length
            ? Math.max(...servers.map((row) => row.tickMaxMs))
            : null,
        serverCpuPercent: average(servers, 'cpuPercent', 'durationMs'),
        clients,
        errors: [...errors],
    }
}
