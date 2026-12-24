import assert from 'node:assert/strict'

import { GameRoom } from '../apps/backend/src/game/room'
import type { RoomSocket } from '../apps/backend/src/game/roomMessaging'
import { roomTickMs } from '../apps/backend/src/game/worldClock'
import { WorldMaps } from '../apps/backend/src/game/worldMaps'
import { ConnectionMetrics } from '../apps/backend/src/network/connectionMetrics'
import { CENTER_LOCATION_ID } from '../contracts/src/world'

const seed = process.env['GAME_WORLD_SEED'] ?? 'grave-lifecycle-19'
const warmup = 60
const frames = 200

function join(room: GameRoom, index: number) {
    const socket = {
        data: { socketId: `probe-${index}` },
        getBufferedAmount: () => 0,
        send: (payload: string) => Buffer.byteLength(payload),
    } as unknown as RoomSocket
    const metrics = new ConnectionMetrics(socket)
    room.handleOpen(socket)
    room.handleMessage(
        socket,
        JSON.stringify({
            type: 'join',
            nickname: `Probe ${index}`,
            heroClass: index === 0 ? 'cleric' : 'ranger',
        })
    )
    assert.ok(metrics.characterId, 'Benchmark client failed to join')
    return metrics
}

const round = (n: number) => Math.round(n * 100) / 100

/** Isolated in-memory world. Run the normal room loop with logical time and no socket I/O. */
function measure(players: number) {
    let now = Date.now()
    const maps = new WorldMaps({ seed })
    const room = new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
        worldClock: () => now,
        emptyWorldMode: 'always',
    })
    try {
        const clients = Array.from({ length: players }, (_, i) => join(room, i))
        const actors = Array.from(
            room.characterIds(),
            (id) => room.getCharacter(id)?.archetype
        )
        const step = () => {
            now += roomTickMs
            // Drive the same tick as RoomLoop.start without timers or a production test endpoint.
            room['loop']['advance']()
        }
        for (let i = 0; i < warmup; i++) step()
        for (const client of clients) client.take()
        const durations: number[] = []
        const startCpu = process.cpuUsage()
        for (let i = 0; i < frames; i++) {
            const start = performance.now()
            step()
            durations.push(performance.now() - start)
        }
        const { user, system } = process.cpuUsage(startCpu)
        const snapshots = clients.map((client) => client.take())
        for (const sample of snapshots) assert.equal(sample.snapshots, frames)
        const tickMs = durations.reduce((sum, n) => sum + n, 0) / frames
        const prepareMs = snapshots.reduce(
            (sum, sample) => sum + sample.prepareAvgMs,
            0
        )
        durations.sort((a, b) => a - b)
        return {
            seed,
            players,
            frames,
            initialActors: actors.length,
            wolves: actors.filter((type) => type === 'wolf').length,
            hares: actors.filter((type) => type === 'hare').length,
            budgetMs: roomTickMs,
            meanMs: round(tickMs),
            p50Ms: round(durations[Math.ceil(frames * 0.5) - 1]!),
            p95Ms: round(durations[Math.ceil(frames * 0.95) - 1]!),
            overBudget: durations.filter((ms) => ms > roomTickMs).length,
            snapshotMs: round(prepareMs),
            otherMs: round(tickMs - prepareMs),
            cpuMs: round((user + system) / 1000 / frames),
        }
    } finally {
        room.stop()
    }
}

for (const count of [1, 5]) console.log(JSON.stringify(measure(count)))
