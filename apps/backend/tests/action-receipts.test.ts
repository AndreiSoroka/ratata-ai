import type { TrackedActionMessage } from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { parseClientMessage } from '../src/game/messages'
import type { GameRoom } from '../src/game/room'
import { joinScenarioRoom, openScenarioRoom } from './scenarioRoomHelpers'
import { streamFixture } from './snapshotStreamFixture'
import { receivedSnapshot } from './snapshotTestHelpers'

const first = '0123456789abcdef0123456789abcdef'
const latest = 'b'.repeat(32)
let room: GameRoom | undefined
afterEach(() => {
    room?.stop()
    room = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it.each([
    { type: 'attack', targetId: 'target' },
    {
        type: 'auto_action',
        action: { kind: 'attack', targetId: 'target', once: true },
    },
    { type: 'auto_action', action: null },
    { type: 'weak_auto_attack' },
    { type: 'use_ability', abilityId: 'blink' },
    { type: 'use_ability', abilityId: 'sniper_shot' },
    { type: 'inventory_action', action: 'eat', itemInstanceId: 'food' },
])('separates receipt metadata from the validated $type command', (message) => {
    const raw = JSON.stringify({ ...message, actionReceiptId: first })
    expect(parseClientMessage(raw)).toEqual({ message, actionReceiptId: first })
})

it.each([
    null,
    1,
    {},
    [first],
    first.slice(1),
    first + 'a',
    first + '\n',
    first.toUpperCase(),
    'x'.repeat(32),
])('rejects malformed action receipt %j', (actionReceiptId) => {
    const raw = JSON.stringify({ type: 'attack', actionReceiptId })
    expect(parseClientMessage(raw)).toEqual({ error: 'Invalid action receipt' })
})

it.each([
    { type: 'attack', targetId: '' },
    { type: 'weak_auto_attack', extra: true },
    { type: 'use_ability', abilityId: 'unknown' },
    { type: 'set_prayer_focus', targetId: null },
    { type: 'move_input', axis: { x: 0, y: 0 } },
    { type: 'join', nickname: 'Player' },
    { type: 'connection_ping', id: 1 },
    { type: 'snapshot_resync' },
])('rejects tracking on invalid or unrelated $type commands', (message) => {
    const raw = JSON.stringify({ ...message, actionReceiptId: first })
    expect(parseClientMessage(raw)).toEqual({ error: 'Invalid tracked action' })
})

it('delivers only the latest processed action privately after a skipped frame, alongside stop correction', () => {
    room = openScenarioRoom()
    const owner = streamFixture()
    room.handleOpen(owner.socket)
    room.handleMessage(
        owner.socket,
        JSON.stringify({ type: 'join', nickname: 'Hero' })
    )
    const observer = joinScenarioRoom(room, 'Observer')
    const attack: TrackedActionMessage = {
        type: 'attack',
        actionReceiptId: first,
    }
    room.handleMessage(owner.socket, JSON.stringify(attack))
    const refused: TrackedActionMessage = {
        type: 'inventory_action',
        action: 'eat',
        itemInstanceId: 'missing',
        actionReceiptId: latest,
    }
    room.handleMessage(owner.socket, JSON.stringify(refused))
    owner.getBufferedAmount.mockReturnValueOnce(1)
    vi.advanceTimersByTime(50)
    expect(receivedSnapshot(owner.frames).actionReceiptId).toBeUndefined()
    room.handleMessage(
        owner.socket,
        JSON.stringify({
            type: 'move_input',
            axis: { x: 0, y: 0 },
            stopCorrection: { id: 7 },
        })
    )
    vi.advanceTimersByTime(50)
    expect(owner.last().type).toBe('snapshot_delta')
    expect(receivedSnapshot(owner.frames)).toMatchObject({
        actionReceiptId: latest,
        stopCorrection: { id: 7, status: 'rejected' },
    })
    room.handleMessage(
        owner.socket,
        JSON.stringify({ ...attack, targetId: '' })
    )
    expect(owner.last()).toMatchObject({
        type: 'error',
        code: 'invalid_message',
    })
    room.handleMessage(
        owner.socket,
        JSON.stringify({ type: 'snapshot_resync' })
    )
    vi.advanceTimersByTime(50)
    expect(owner.last()).toMatchObject({
        type: 'snapshot',
        snapshot: { actionReceiptId: latest },
    })
    expect(JSON.stringify(observer.sent)).not.toContain('actionReceiptId')
    room.handleClose(owner.socket)
    const reconnected = joinScenarioRoom(room, 'Hero')
    vi.advanceTimersByTime(50)
    expect(receivedSnapshot(reconnected.sent).actionReceiptId).toBeUndefined()
})

it('clears the previous receipt when a socket joins again', () => {
    room = openScenarioRoom()
    const player = joinScenarioRoom(room, 'Hero')
    const action: TrackedActionMessage = {
        type: 'weak_auto_attack',
        actionReceiptId: first,
    }
    player.send(action)
    vi.advanceTimersByTime(50)
    expect(receivedSnapshot(player.sent).actionReceiptId).toBe(first)
    player.send({ type: 'join', nickname: 'New hero' })
    vi.advanceTimersByTime(50)
    expect(receivedSnapshot(player.sent).actionReceiptId).toBeUndefined()
})
