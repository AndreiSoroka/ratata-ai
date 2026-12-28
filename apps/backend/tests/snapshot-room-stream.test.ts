import type { ServerMessage } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createItemInstance } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { RewardReservations } from '../src/game/rewardReservations'
import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'
import type { SnapshotBroadcast } from '../src/game/roomSnapshot'
import { snapshotStream } from '../src/game/snapshotStreamState'
import { hasQueuedStopCorrection } from '../src/game/stopCorrectionJournal'
import { enableHerbalism } from './herbalismTestFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const rooms: GameRoom[] = []
beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    vi.stubGlobal('Bun', { env: {} })
})
afterEach(() => {
    for (const room of rooms.splice(0)) {
        room.stop()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
})
function roomFixture() {
    const room = new GameRoom(undefined, {
        emptyWorldMode: 'paused_when_empty',
    })
    rooms.push(room)
    room.start()
    return room
}

it('projects spendable units only in the owning player’s bag', () => {
    const room = roomFixture()
    const { actor: owner } = joinScenarioRoom(room, 'Stock owner')
    const { actor: observer } = joinScenarioRoom(room, 'Stock observer')
    observer.position = { ...owner.position }
    const grain = createItemInstance('grain', 4)
    const herb = createItemInstance('magical_herb')
    owner.inventory.push(grain, herb)
    const reservation = new RewardReservations()
    expect(
        reservation.reserve(
            'promise',
            {
                inventory: owner.inventory,
                wallet: room.adventureForWorkers().walletFor(owner.id),
            },
            0,
            [
                { instanceId: grain.instanceId, quantity: 2 },
                { instanceId: herb.instanceId, quantity: 1 },
            ]
        )
    ).toBe(true)
    const seeOwner = (viewerId: string) =>
        room
            .snapshot(1000, owner.locationId, viewerId)
            .characters.find(({ id }) => id === owner.id)?.inventory

    expect(seeOwner(owner.id)).toEqual(
        expect.arrayContaining([
            {
                itemId: 'grain',
                instanceId: grain.instanceId,
                quantity: 4,
                spendableQuantity: 2,
            },
            {
                itemId: 'unknown_herb',
                instanceId: herb.instanceId,
                spendableQuantity: 0,
            },
        ])
    )
    expect(seeOwner(observer.id)).toEqual([])
    reservation.release('promise')
    expect(seeOwner(owner.id)).toContainEqual({
        itemId: 'grain',
        instanceId: grain.instanceId,
        quantity: 4,
    })
})

it('reuses raw location data within one broadcast and projects each observer separately', () => {
    const room = roomFixture()
    const { actor: expert } = joinScenarioRoom(room, 'Herbalist')
    const { actor: novice } = joinScenarioRoom(room, 'Apprentice')
    novice.position = { ...expert.position }
    enableHerbalism(expert)
    expert.inventory.push(createItemInstance('magical_herb'))
    novice.inventory.push(createItemInstance('magical_herb'))
    const view = (id: string, cache?: SnapshotBroadcast) =>
        room.snapshot(1000, expert.locationId, id, cache)
    const expected = [view(expert.id), view(novice.id)]
    const resources = vi.spyOn(room.adventureForWorkers(), 'resourceSnapshot')
    const cache: SnapshotBroadcast = {
        characters: new Map(),
        locations: new Map(),
    }
    const actual = [view(expert.id, cache), view(novice.id, cache)]
    expect(resources).toHaveBeenCalledTimes(1)
    expect(actual).toEqual(expected)
    expect(
        actual[1]?.characters.find(({ id }) => id === expert.id)?.inventory
    ).toEqual([])
    expect(
        actual[1]?.characters.find(({ id }) => id === novice.id)?.inventory
    ).toContainEqual(expect.objectContaining({ itemId: 'unknown_herb' }))
    expect(expert.snapshot(1000, false).inventory).toEqual([])
    view(expert.id, { characters: new Map(), locations: new Map() })
    expect(resources).toHaveBeenCalledTimes(2)
    resources.mockRestore()
})

it('strips fabricated resync ownership and requires a joined socket', () => {
    expect(
        parseClientMessage(
            JSON.stringify({
                type: 'snapshot_resync',
                playerId: 'foreign',
                seq: 500,
            })
        )
    ).toEqual({ message: { type: 'snapshot_resync' } })
    const room = roomFixture()
    const frames: ServerMessage[] = []
    const socket = {
        send: (payload: string) =>
            frames.push(JSON.parse(payload) as ServerMessage),
    } as RoomSocket
    room.handleOpen(socket)
    room.handleMessage(socket, JSON.stringify({ type: 'snapshot_resync' }))
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'not_joined' })
    expect(snapshotStream(socket).pendingResync).toBe(false)
})

it('schedules fresh resync on the next normal tick even while a joined actor is dead', () => {
    const room = roomFixture()
    const player = joinScenarioRoom(room, 'Resync observer')
    const streamId = snapshotStream(player.socket).streamId
    player.actor.alive = false
    const count = player.sent.length
    player.send({ type: 'snapshot_resync' })
    expect(player.sent).toHaveLength(count)
    expect(snapshotStream(player.socket).pendingResync).toBe(true)
    vi.advanceTimersByTime(50)
    const full = player.sent
        .filter((message) => message.type === 'snapshot')
        .at(-1)
    expect(full).toMatchObject({
        type: 'snapshot',
        streamId,
        seq: 1,
        snapshot: { stepMs: 50, serverTime: 1050 },
    })
    expect(
        full?.snapshot.characters.find(
            (character) => character.id === player.actor.id
        )?.alive
    ).toBe(false)
    expect(snapshotStream(player.socket).pendingResync).toBe(false)
})

it('answers a replayed stop on the next tick even if its receipt is identical', () => {
    const room = roomFixture()
    const player = joinScenarioRoom(room, 'Replay stop')
    const { socket, actor } = player
    player.send({
        type: 'set_viewport',
        locationId: actor.locationId,
        bounds: { left: 0, top: 0, right: 16, bottom: 16 },
    })
    vi.advanceTimersByTime(50)
    const stream = snapshotStream(socket)
    const stop = {
        type: 'move_input',
        axis: { x: 0, y: 0 },
        stopCorrection: {
            id: 1,
            streamId: stream.streamId,
            seq: stream.seq,
            position: { ...actor.position },
        },
    } as const
    player.send(stop)
    vi.advanceTimersByTime(50)
    expect(stream.baseline?.stopCorrection).toEqual({
        id: 1,
        status: 'rejected',
    })
    const first = stream.seq
    player.send(stop)
    expect(hasQueuedStopCorrection(socket, actor)).toBe(true)
    vi.advanceTimersByTime(50)
    expect(stream.seq).toBe(first + 1)
    expect(hasQueuedStopCorrection(socket, actor)).toBe(false)
    expect(stream.baseline?.stopCorrection).toEqual({
        id: 1,
        status: 'rejected',
    })
})

it('reuses raw non-owner snapshots within one tick and keeps each player view private', () => {
    const room = roomFixture()
    const first = joinScenarioRoom(room, 'First witness')
    const owner = joinScenarioRoom(room, 'Pack observer', 'ranger')
    const second = joinScenarioRoom(room, 'Second witness')
    owner.actor.inventory.push(createItemInstance('wood'))
    owner.actor.progression.constellations.opened.add('prayer.omen1')
    first.actor.exactCombatNumbers = true
    second.actor.exactCombatNumbers = false
    const snapshot = vi.spyOn(owner.actor, 'snapshot')
    const view = (player: typeof first) =>
        snapshotStream(player.socket).baseline?.characters.find(
            (entry) => entry.id === owner.actor.id
        )
    vi.advanceTimersByTime(50)
    expect(snapshot.mock.calls.filter(([, own]) => own === false)).toHaveLength(
        1
    )
    expect(view(owner)?.inventory.length).toBeGreaterThan(0)
    expect(view(owner)?.relationship).toBe('self')
    const deity = view(owner)?.progression?.deity
    expect(deity?.perception).toBe('hint')
    expect(deity?.omenMessage?.key).toMatch(
        /^game\.omen\.(benevolent|neutral|wrathful)$/
    )
    for (const other of [first, second]) {
        expect(view(other)).toMatchObject({
            inventory: [],
            relationship: 'friendly',
        })
        expect(view(other)?.resources.satiety).toBeUndefined()
        expect(view(other)?.progression?.deity).not.toHaveProperty(
            'omenMessage'
        )
    }

    owner.actor.hp -= 1
    vi.advanceTimersByTime(50)
    expect(snapshot.mock.calls.filter(([, own]) => own === false)).toHaveLength(
        2
    )
    expect(view(first)?.health).toMatchObject({
        kind: 'exact',
        current: owner.actor.hp,
    })
    expect(view(second)?.health.kind).toBe('percent')
})

it('resets stream after an actual empty-world pause/resume without advancing logical pause time', () => {
    const room = roomFixture()
    const player = joinScenarioRoom(room, 'Paused stream')
    vi.advanceTimersByTime(50)
    const beforeRevision = snapshotStream(player.socket).scope
        ?.clockResumeRevision
    const before = room.gameplayNow()
    room.handleClose(player.socket)
    vi.advanceTimersByTime(5000)
    expect(room.gameplayNow()).toBe(before)
    room.handleOpen(player.socket)
    room.handleMessage(
        player.socket,
        JSON.stringify({ type: 'join', nickname: 'Paused stream' })
    )
    const after = snapshotStream(player.socket)
    expect(beforeRevision).toBe(1)
    expect(after.scope?.clockResumeRevision).toBe(2)
    expect(after.baseline?.serverTime).toBe(before)
    expect(after.baseline?.realTime).toBe(before + 5000)
    expect(after.baseline?.stepMs).toBe(0)
    vi.advanceTimersByTime(50)
    expect(snapshotStream(player.socket).baseline?.serverTime).toBe(before + 50)
    expect(snapshotStream(player.socket).baseline?.realTime).toBe(before + 5050)
    expect(snapshotStream(player.socket).baseline?.stepMs).toBe(50)
})
