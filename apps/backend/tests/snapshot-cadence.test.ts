import type {
    CharacterSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import {
    requestSnapshotResync,
    sendSnapshot,
    sendWorldInit,
} from '../src/game/roomMessaging'
import { snapshotStream } from '../src/game/snapshotStreamState'
import { ConnectionMetrics } from '../src/network/connectionMetrics'
import {
    initialMessage,
    required,
    streamFixture,
} from './snapshotStreamFixture'
import { receivedSnapshot } from './snapshotTestHelpers'

function fixture() {
    const f = streamFixture()
    const metrics = new ConnectionMetrics(f.socket)
    const onSent = vi.fn()
    const send = (snapshot: WorldSnapshot, urgent = false) =>
        sendSnapshot(f.socket, () => snapshot, {
            playerId: 'hero',
            onSent,
            urgent,
        })
    const walking = (tick: number, x: number, displacement = 5) => {
        const snapshot = f.snapshot(tick)
        const walker = f.actor.snapshot(snapshot.serverTime)
        walker.id = 'traveler'
        walker.animation = { action: 'walk', startedAt: 50 }
        walker.position = { x, y: 120 }
        walker.velocity = { x: displacement, y: 0 }
        snapshot.characters.push(walker)
        return snapshot
    }
    return {
        ...f,
        publish: send,
        walking,
        metrics,
        onSent,
        stream: snapshotStream(f.socket),
    }
}

describe('idle publication', () => {
    it('reuses unchanged detached branches independently when actors and scenery change', () => {
        const f = fixture()
        f.publish(f.walking(1, 120))
        const first = required(f.stream.baseline)
        const walking = f.walking(2, 125)
        f.publish(walking, true)
        const second = required(f.stream.baseline)
        expect(second.items).toBe(first.items)
        expect(second.characters).not.toBe(first.characters)
        expect(second.characters).not.toBe(walking.characters)
        f.publish({ ...walking, tick: 3, serverTime: 150, dungeonDraft: true })
        expect(f.stream.baseline?.characters).toBe(second.characters)
        expect(f.stream.baseline).toEqual(receivedSnapshot(f.frames))
        expect(second.dungeonDraft).toBeUndefined()
    })

    it('sends the first step, then reuses detached content and advances only accepted state every 250 ms', () => {
        const f = fixture()
        sendWorldInit(f.socket, initialMessage(f.snapshot()))
        f.publish({ ...f.snapshot(2), realTime: 500 })
        const base = required(f.stream.baseline)
        expect(base.stepMs).toBe(50)
        for (let tick = 3; tick <= 6; tick++) {
            f.publish({ ...f.snapshot(tick), realTime: 400 + tick * 50 })
            expect(f.stream.baseline).toBe(base)
        }
        expect(f.onSent).toHaveBeenCalledOnce()
        f.publish(f.snapshot(7))
        expect(f.onSent).toHaveBeenCalledTimes(2)
        expect(f.last()).toMatchObject({
            type: 'snapshot_delta',
            baseSeq: 1,
            seq: 2,
            tick: 7,
            serverTime: 350,
            stepMs: 50,
        })
        expect(f.last()).not.toHaveProperty('patch')
        expect(f.stream.baseline?.characters).toBe(base.characters)
        expect(base.realTime).toBe(500)
        expect(f.stream.baseline).toEqual(receivedSnapshot(f.frames))
        expect(f.stream.baseline).not.toHaveProperty('realTime')
        expect(f.metrics.take()).toMatchObject({
            snapshots: 2,
            skipped: 0,
            suppressedIdle: 4,
            suppressedMotion: 0,
        })
    })

    it('preserves the small legacy time header when disabled and supports a per-stream override', () => {
        vi.stubEnv('GAME_SNAPSHOT_CADENCE', '0')
        try {
            const f = fixture()
            f.publish(f.snapshot(1))
            f.publish(f.snapshot(2))
            expect(f.last()).toMatchObject({ type: 'snapshot_delta', tick: 2 })
            sendSnapshot(f.socket, () => f.snapshot(3), {
                playerId: 'hero',
                adaptive: true,
            })
            expect(f.frames).toHaveLength(2)
        } finally {
            vi.unstubAllEnvs()
        }
    })
})

describe('timer publication', () => {
    it('publishes the beginning, changed deadline and completion of an ordinary cooldown immediately', () => {
        const f = fixture()
        function publish(tick: number, remaining: number) {
            const snapshot = f.snapshot(tick)
            const actor = required(snapshot.characters[0])
            actor.cooldowns.attackMsLeft = remaining
            required(actor.movement).dashCooldownMsLeft = remaining
            required(actor.abilities).cooldowns.pray = remaining
            actor.theft = {
                cooldownMsLeft: remaining,
                wantedMsLeft: remaining,
                lastResult: null,
                accusations: [],
                blacklisted: false,
            }
            f.publish(snapshot)
        }
        publish(1, 0)
        publish(2, 400)
        publish(3, 350)
        publish(4, 300)
        expect(f.frames).toHaveLength(2)
        expect(f.last()).toMatchObject({ tick: 2 })
        publish(5, 100)
        expect(f.last()).toMatchObject({ tick: 5 })
        publish(6, 50)
        publish(7, 0)
        expect(f.frames).toHaveLength(4)
        expect(f.last()).toMatchObject({ tick: 7 })
        expect(receivedSnapshot(f.frames)).toEqual(f.stream.baseline)
    })

    it('publishes a timer reset to the last sent duration even when it produces no patch', () => {
        const f = fixture()
        function publish(tick: number, left: number) {
            const frame = f.snapshot(tick)
            required(frame.characters[0]).cooldowns.attackMsLeft = left
            f.publish(frame)
        }
        publish(1, 500)
        publish(2, 450)
        expect(f.frames).toHaveLength(1)
        publish(3, 500)
        expect(f.last()).toMatchObject({
            type: 'snapshot_delta',
            tick: 3,
            seq: 1,
        })
        expect(f.last()).not.toHaveProperty('patch')
    })

    it('recognizes authorized deity countdowns but never hides a change of perception', () => {
        const f = fixture()
        function publish(tick: number, disclose: boolean) {
            const snapshot = f.snapshot(tick)
            const progression = required(
                required(snapshot.characters[0]).progression
            )
            progression.deity.changesInMs = 2000 - snapshot.serverTime
            progression.otherDeities = [
                {
                    ...progression.deity,
                    id: 'road',
                    mood: disclose ? 'neutral' : null,
                },
            ]
            f.publish(snapshot)
        }
        publish(1, true)
        publish(2, true)
        expect(f.frames).toHaveLength(1)
        publish(3, false)
        expect(f.last()).toMatchObject({ tick: 3 })
        publish(4, false)
        expect(f.frames).toHaveLength(2)
    })
})

describe('remote movement publication', () => {
    it('uses the normalized speed for variable steps and skips at most one intermediate frame', () => {
        const f = fixture()
        f.publish(f.walking(1, 100))
        f.publish({ ...f.walking(2, 104, 4), stepMs: 40, serverTime: 90 })
        expect(f.frames).toHaveLength(1)
        f.publish({ ...f.walking(3, 108, 4), stepMs: 40, serverTime: 130 })
        expect(f.last()).toMatchObject({
            type: 'snapshot_delta',
            tick: 3,
            stepMs: 40,
            seq: 1,
            baseSeq: 0,
        })
        f.publish({ ...f.walking(4, 114, 6), stepMs: 60, serverTime: 190 })
        f.publish(f.walking(5, 120, 6))
        expect(f.last()).toMatchObject({
            tick: 5,
            stepMs: 50,
            baseSeq: 1,
            seq: 2,
        })
        expect(f.metrics.take()).toMatchObject({
            snapshots: 3,
            skipped: 0,
            suppressedMotion: 2,
        })
        expect(receivedSnapshot(f.frames)).toEqual(f.stream.baseline)
    })

    it('publishes a turn following a suppressed point with the actual final leg', () => {
        const f = fixture()
        f.publish(f.walking(1, 100))
        f.publish(f.walking(2, 105))
        const next = f.walking(3, 105)
        const actor = required(next.characters[1])
        actor.velocity = { x: 0, y: 5 }
        actor.position.y += 5
        f.publish(next)
        expect(f.frames).toHaveLength(2)
        expect(receivedSnapshot(f.frames).characters[1]).toMatchObject({
            position: { x: 105, y: 125 },
            velocity: { x: 0, y: 5 },
        })
    })

    const transitions: Record<string, (actor: CharacterSnapshot) => void> = {
        speed: (actor) => {
            actor.velocity.x = 2
        },
        position: (actor) => {
            actor.position.x += 1
        },
        turn: (actor) => {
            actor.velocity.y = 5
        },
        stopped: (actor) => {
            actor.velocity.x = 0
        },
        arrival: (actor) => {
            required(actor.movement).continuationUntil = 100
        },
        route: (actor) => {
            actor.path = [{ x: 150, y: 120 }]
        },
        health: (actor) => {
            actor.health = { kind: 'percent', percent: 80 }
        },
        cooldown: (actor) => {
            actor.cooldowns.attackMsLeft = 100
        },
    }
    it.each(Object.keys(transitions))(
        'publishes a change in %s right away',
        (kind) => {
            const f = fixture()
            f.publish(f.walking(1, 100))
            const next = f.walking(2, 105)
            required(transitions[kind])(required(next.characters[1]))
            f.publish(next)
            expect(f.last()).toMatchObject({ tick: 2 })
        }
    )

    it('keeps combat, casting, dashes and local movement on every tick', () => {
        const f = fixture()
        for (let tick = 1; tick <= 10; tick++) {
            const frame = f.walking(tick, 100 + 5 * tick)
            const owner = required(frame.characters[0])
            if (tick <= 2) {
                owner.animation.action = 'attack'
            } else if (tick <= 4) {
                required(owner.movement).dashing = true
            } else if (tick <= 6) {
                required(owner.abilities).ashCasting = {
                    abilityId: 'ash_tame',
                    startedAt: 200,
                    completesAt: 350,
                }
            } else if (tick <= 8) {
                owner.position = { x: 100 + 5 * tick, y: 120 }
                owner.velocity = { x: 5, y: 0 }
                owner.animation.action = 'walk'
            }
            f.publish(frame, tick > 8)
        }
        expect(f.frames).toHaveLength(10)
    })
})

describe('priority over publication limits', () => {
    it('sends visibility changes, periodic keyframes, resyncs and queued answers before idle deadlines', () => {
        const f = fixture()
        f.publish(f.walking(1, 100))
        f.publish(f.walking(2, 105))
        f.publish(f.snapshot(3))
        expect(f.last()).toMatchObject({ tick: 3 })
        f.publish(f.snapshot(4), true)
        expect(f.last()).toMatchObject({ tick: 4 })
        f.stream.keyframeAt = 250
        f.publish(f.snapshot(5))
        expect(f.last()).toMatchObject({
            type: 'snapshot',
            snapshot: { tick: 5 },
        })
        requestSnapshotResync(f.socket, 300)
        f.publish(f.snapshot(6))
        expect(f.last()).toMatchObject({
            type: 'snapshot',
            snapshot: { tick: 6 },
        })
    })

    it('recovers immediately after a native drop or backpressure without committing skipped content', () => {
        const f = fixture()
        f.publish(f.snapshot(1))
        const base = f.stream.baseline
        f.getBufferedAmount.mockReturnValueOnce(1)
        f.publish(f.snapshot(2))
        f.send.mockReturnValueOnce(0)
        f.publish(f.snapshot(3))
        expect(f.stream.baseline).toBe(base)
        f.publish(f.snapshot(4))
        expect(f.last()).toMatchObject({ tick: 4, baseSeq: 0, seq: 1 })
        expect(f.metrics.take()).toMatchObject({
            snapshots: 2,
            skipped: 2,
            suppressedIdle: 0,
        })
    })
})
