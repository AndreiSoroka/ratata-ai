import { PLAYER_LOGOUT_CLOSE_CODE } from '@my-game-ratata/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'
import { startHeartbeat } from '../src/network/socketHeartbeat'
import { createWebSocketHandlers } from '../src/server'
import { joinScenarioRoom, walkToScenarioPoint } from './scenarioRoomHelpers'

let room: GameRoom

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    room = new GameRoom(undefined, { emptyWorldMode: 'paused_when_empty' })
    room.start()
})

afterEach(() => {
    room.stop()
    vi.useRealTimers()
})

function makeParty() {
    const leader = joinScenarioRoom(room, 'Север')
    const guest = joinScenarioRoom(room, 'Восток')
    walkToScenarioPoint(guest, leader.actor.position)
    const roster = () =>
        room.snapshot(
            room.gameplayNow(),
            guest.actor.locationId,
            guest.actor.id
        ).party
    leader.send({ type: 'party_invite', targetId: guest.actor.id })
    const invite = roster()?.invitations[0]
    if (invite === undefined) {
        throw new Error('Expected party invitation')
    }
    guest.send({ type: 'party_answer', invitationId: invite.id, accept: true })
    expect(roster()?.leaderId).toBe(leader.actor.id)
    return { leader, guest, roster }
}

it.each([9999, 10000])(
    'checks the real deadline before world_init in a paused room at %i ms',
    (elapsed) => {
        const { leader, guest } = makeParty()
        room.handleClose(leader.socket)
        room.handleClose(guest.socket)
        const pausedAt = room.gameplayNow()
        // No simulation tick runs before the next join.
        vi.setSystemTime(Date.now() + elapsed)
        expect(room.gameplayNow()).toBe(pausedAt)
        const returned = joinScenarioRoom(room, leader.actor.nickname)
        const init = returned.sent.find((m) => m.type === 'world_init')
        expect(init?.snapshot.party?.leaderId).toBe(
            elapsed < 10000 ? leader.actor.id : null
        )
    }
)

it('expires seats during a paused world without resuming the simulation', () => {
    const { leader, guest, roster } = makeParty()
    room.handleClose(leader.socket)
    room.handleClose(guest.socket)
    const frozen = room.gameplayNow()
    vi.advanceTimersByTime(10000)
    expect(room.gameplayNow()).toBe(frozen)
    expect(roster()?.partyId).toBeNull()
})

it('does not renew the seat for a failed initial snapshot or a repeated close', () => {
    const { leader, guest, roster } = makeParty()
    room.handleClose(leader.socket)
    vi.setSystemTime(Date.now() + 9000)
    const broken = { send: () => 0, close: vi.fn() } as unknown as RoomSocket
    room.handleOpen(broken)
    room.handleMessage(
        broken,
        JSON.stringify({ type: 'join', nickname: leader.actor.nickname })
    )
    room.handleClose(leader.socket)
    expect(roster()?.leaderId).toBe(leader.actor.id)
    vi.setSystemTime(Date.now() + 1000)
    const late = joinScenarioRoom(room, leader.actor.nickname)
    expect(roster()?.leaderId).toBe(guest.actor.id)
    expect(
        late.sent.find((m) => m.type === 'world_init')?.snapshot.party?.partyId
    ).toBeNull()
})

it('releases the leader immediately on a confirmed menu exit', async () => {
    const { leader, guest, roster } = makeParty()
    startHeartbeat(leader.socket, performance.now())
    await createWebSocketHandlers(room).close?.(
        leader.socket,
        PLAYER_LOGOUT_CLOSE_CODE,
        ''
    )
    expect(roster()?.leaderId).toBe(guest.actor.id)
    expect(roster()?.members).toHaveLength(1)
})

it('keeps the seat on a rejected switch and releases it on successful hero change', () => {
    const { leader, guest, roster } = makeParty()
    leader.send({ type: 'join', nickname: guest.actor.nickname })
    expect(roster()?.leaderId).toBe(leader.actor.id)
    leader.send({ type: 'join', nickname: 'Юг' })
    expect(roster()?.leaderId).toBe(guest.actor.id)
    expect(roster()?.members).toHaveLength(1)
})

it('keeps the previous seat if a hero switch cannot deliver world_init', () => {
    const { leader, roster } = makeParty()
    vi.spyOn(leader.socket, 'send').mockReturnValue(0)
    leader.send({ type: 'join', nickname: 'Юг' })
    expect(leader.actor.connected).toBe(false)
    expect(roster()?.leaderId).toBe(leader.actor.id)
    const returned = joinScenarioRoom(room, leader.actor.nickname)
    expect(
        returned.sent.find((m) => m.type === 'world_init')?.snapshot.party
            ?.leaderId
    ).toBe(leader.actor.id)
})
