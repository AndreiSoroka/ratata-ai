import assert from 'node:assert/strict'

import type { ClientMessage, ViewportBounds } from '@my-game-ratata/contracts'

import { NavigationService } from '../apps/backend/src/game/navigation'
import { GameRoom } from '../apps/backend/src/game/room'
import type { RoomSocket } from '../apps/backend/src/game/roomMessaging'
import { socketViewport } from '../apps/backend/src/game/roomViewport'
import { roomTickMs } from '../apps/backend/src/game/worldClock'
import { WorldMaps } from '../apps/backend/src/game/worldMaps'
import { ConnectionMetrics } from '../apps/backend/src/network/connectionMetrics'
import { CENTER_LOCATION_ID } from '../contracts/src/world'

const seed = process.env['GAME_WORLD_SEED'] ?? 'grave-lifecycle-19'
const warmup = 60
const frames = 200
const cadence =
    process.env['GAME_SNAPSHOT_CADENCE'] !== '0' &&
    process.env['GAME_SNAPSHOT_DELTAS'] !== '0'
type Scenario = 'city' | 'idle' | 'walking'

export function join(room: GameRoom, index: number) {
    const socket = {
        data: { socketId: `probe-${index}` },
        getBufferedAmount: () => 0,
        send: (payload: string) => Buffer.byteLength(payload),
    } as unknown as RoomSocket
    const metrics = new ConnectionMetrics(socket)
    const send = (message: ClientMessage) =>
        room.handleMessage(socket, JSON.stringify(message))
    room.handleOpen(socket)
    send({
        type: 'join',
        nickname: `Probe ${index}`,
        heroClass: index === 0 ? 'cleric' : 'ranger',
    })
    assert.ok(metrics.characterId, 'Benchmark client failed to join')
    const actor = room.getCharacter(metrics.characterId)
    assert.ok(actor)
    // Match a 1280 × 800 camera at 3× zoom with RuntimeViewport's 32 px grid.
    let previous: ViewportBounds | undefined
    const updateViewport = () => {
        const { x, y } = actor.position
        const bounds = {
            left: Math.floor((x - 640 / 3) / 32) * 32,
            top: Math.floor((y - 400 / 3) / 32) * 32,
            right: Math.ceil((x + 640 / 3) / 32) * 32,
            bottom: Math.ceil((y + 400 / 3) / 32) * 32,
        }
        if (
            previous?.left === bounds.left &&
            previous.top === bounds.top &&
            previous.right === bounds.right &&
            previous.bottom === bounds.bottom
        )
            return
        send({ type: 'set_viewport', locationId: actor.locationId, bounds })
        previous = bounds
    }
    updateViewport()
    assert.ok(socketViewport(socket, actor.id, actor.locationId))
    return { metrics, actor, send, updateViewport, socket }
}

const round = (n: number) => Math.round(n * 100) / 100

export function createRoom(scenario: Scenario, worldClock: () => number) {
    const options = { worldClock, emptyWorldMode: 'always' as const }
    if (scenario === 'city') {
        const worldMaps = new WorldMaps({ seed })
        return new GameRoom(worldMaps.navigation(CENTER_LOCATION_ID), {
            ...options,
            worldMaps,
        })
    }
    const navigation = new NavigationService({
        id: CENTER_LOCATION_ID,
        width: 100,
        height: 100,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(10_000).fill(false),
        solidLayerNames: [],
    })
    const room = new GameRoom(navigation, {
        ...options,
        npcIdentitySeed: seed,
        npcSpeechSeed: seed,
    })
    // Isolate player traffic from autonomous residents in the same way as the snapshot fixture.
    room['characters'].clear()
    room['controllers'].clear()
    return room
}

/** Isolated in-memory world. Run the normal room loop with logical time and no socket I/O. */
function measure(scenario: Scenario, players: number) {
    let now = Date.now()
    const room = createRoom(scenario, () => now)
    try {
        const clients = Array.from({ length: players }, (_, i) => join(room, i))
        const mover = scenario === 'walking' ? clients[1] : undefined
        mover?.send({ type: 'movement_mode', mode: 'walking' })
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
        for (const client of clients) client.metrics.take()
        const durations: number[] = []
        let movingFrames = 0
        const startCpu = process.cpuUsage()
        for (let i = 0; i < frames; i++) {
            if (mover && i % 20 === 0) {
                mover.send({
                    type: 'move_input',
                    axis: { x: i % 40 === 0 ? 1 : -1, y: 0 },
                })
            }
            if (mover && i % 2 === 0) mover.updateViewport()
            const start = performance.now()
            step()
            durations.push(performance.now() - start)
            if (mover && mover.actor.velocity.x !== 0) movingFrames++
        }
        const { user, system } = process.cpuUsage(startCpu)
        if (mover)
            assert.equal(movingFrames, frames, 'Walker must move on every tick')
        const connections = clients.map((client) => {
            const {
                connectionId,
                snapshots,
                suppressedIdle,
                suppressedMotion,
                prepareTotalMs,
                bytes,
            } = client.metrics.take()
            assert.equal(snapshots + suppressedIdle + suppressedMotion, frames)
            if (!cadence || client === mover) assert.equal(snapshots, frames)
            return {
                connectionId,
                walking: client === mover,
                snapshots,
                suppressedIdle,
                suppressedMotion,
                bytes,
                prepareTotalMs,
            }
        })
        if (cadence && scenario === 'idle') {
            assert.ok(
                connections[0]!.suppressedIdle > 0,
                'No idle frames suppressed'
            )
        }
        if (cadence && scenario === 'walking') {
            assert.ok(
                connections[0]!.suppressedMotion > 0,
                'Observer saw no motion suppression'
            )
        }
        const tickMs = durations.reduce((sum, n) => sum + n, 0) / frames
        const prepareMs =
            connections.reduce(
                (sum, sample) => sum + sample.prepareTotalMs,
                0
            ) / frames
        durations.sort((a, b) => a - b)
        return {
            seed,
            scenario,
            cadence,
            players,
            frames,
            connections,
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

if (import.meta.main) {
    for (const count of [1, 5])
        console.log(JSON.stringify(measure('city', count)))
    console.log(JSON.stringify(measure('idle', 1)))
    console.log(JSON.stringify(measure('walking', 2)))
}
