import { expect, it, vi } from 'vitest'

import { parseClientMessage } from '../src/game/messages'
import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'
import {
    checkHeartbeats,
    confirmHeartbeat,
    finishHeartbeat,
    startHeartbeat,
} from '../src/network/socketHeartbeat'

function transport() {
    const ping = vi.fn()
    const terminate = vi.fn()
    const disconnect = vi.fn()
    const ws = { ping, terminate } as unknown as RoomSocket
    const tick = (now: number) => checkHeartbeats([ws], now, disconnect)
    const pong = (id: string, now: number) =>
        confirmHeartbeat(ws, Buffer.from(id), now)
    startHeartbeat(ws, 0)
    return { ws, tick, pong, disconnect, ping, terminate }
}

it('expires a silent connection once at five seconds, even with an overdue reply', () => {
    const f = transport()
    f.tick(0)
    f.tick(999)
    expect(f.ping).toHaveBeenCalledExactlyOnceWith('1')
    f.tick(1000)
    expect(f.ping).toHaveBeenLastCalledWith('2')
    f.pong('3', 1010)
    f.pong('invalid', 2500)
    f.tick(4999)
    expect(f.disconnect).not.toHaveBeenCalled()
    f.pong('2', 5000)
    f.tick(5000)
    f.tick(10000)
    expect(f.disconnect).toHaveBeenCalledExactlyOnceWith(f.ws)
    expect(f.terminate).toHaveBeenCalledTimes(1)
    expect(finishHeartbeat(f.ws)).toBe(false)
})

it('only a new reply on its own socket can renew the lease', () => {
    const a = transport()
    const b = transport()
    a.tick(0)
    b.tick(0)
    a.tick(1000)
    a.pong('2', 1300)
    a.pong('1', 2400)
    a.pong('2', 4600)
    a.tick(5000)
    b.tick(5000)
    expect(b.disconnect).toHaveBeenCalledOnce()
    a.tick(6299)
    expect(a.disconnect).not.toHaveBeenCalled()
    a.tick(6300)
    expect(a.disconnect).toHaveBeenCalledOnce()
})

it('cannot disconnect a socket after ordinary close', () => {
    const f = transport()
    expect(finishHeartbeat(f.ws)).toBe(true)
    f.tick(5000)
    expect(f.disconnect).not.toHaveBeenCalled()
})

it('validates proof and probe fields without exposing their values', () => {
    const connectionToken = 'a'.repeat(43)
    const resumeToken = 'b'.repeat(43)
    const join = { type: 'join', nickname: 'Север', connectionToken }
    for (const invalid of [
        join,
        { ...join, resumeToken, createOnly: true },
        { ...join, resumeToken, connectionToken: 'bad' },
    ]) {
        expect(parseClientMessage(JSON.stringify(invalid))).toEqual({
            error: 'Invalid connection token',
        })
    }
    expect(
        parseClientMessage(JSON.stringify({ ...join, resumeToken })).message
    ).toEqual({ ...join, resumeToken })
    for (const id of [-1, 0.1, null, '23', Number.MAX_SAFE_INTEGER + 1]) {
        expect(
            parseClientMessage(JSON.stringify({ type: 'connection_ping', id }))
                .error
        ).toBeDefined()
    }
})

it('answers only the current joined socket even while motion probes are suppressed', () => {
    const send = vi.fn(() => 1)
    const ws = { send, getBufferedAmount: () => 10 } as unknown as RoomSocket
    const room = new GameRoom()
    const ping = () =>
        room.handleMessage(
            ws,
            JSON.stringify({ type: 'connection_ping', id: 7 })
        )
    try {
        room.handleOpen(ws)
        ping()
        expect(send).not.toHaveBeenCalled()
        room.handleMessage(
            ws,
            JSON.stringify({ type: 'join', nickname: 'Путник' })
        )
        send.mockClear()
        ping()
        expect(send).toHaveBeenCalledExactlyOnceWith(
            JSON.stringify({ type: 'connection_pong', id: 7 }),
            true
        )
        room.handleClose(ws)
        send.mockClear()
        ping()
        room.handleMessage(
            ws,
            JSON.stringify({ type: 'join', nickname: 'Запоздалый' })
        )
        expect(send).not.toHaveBeenCalled()
    } finally {
        room.stop()
    }
})
