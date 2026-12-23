import {
    type ClientMessage,
    isPlayerResumeToken,
    type ServerMessage,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { createItemInstance } from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { GameRoom } from '../src/game/room'
import type { RoomSocket } from '../src/game/roomMessaging'

afterEach(() => {
    vi.unstubAllGlobals()
})

const nickname = 'Искра у дороги'
const fresh = { type: 'join', nickname, requestResumeToken: true } as const

it('validates resume credentials at the command boundary without echoing them in errors', () => {
    const resumeToken = 'A'.repeat(43)
    const connectionToken = 'B'.repeat(43)
    expect(
        parseClientMessage(
            JSON.stringify({ ...fresh, resumeToken, connectionToken })
        )
    ).toEqual({
        message: { ...fresh, resumeToken, connectionToken },
    })
    for (const invalid of [
        { connectionToken },
        { resumeToken, connectionToken: 'invalid!' },
        { resumeToken, connectionToken, createOnly: true },
    ]) {
        expect(
            parseClientMessage(JSON.stringify({ ...fresh, ...invalid }))
        ).toEqual({
            error: 'Invalid connection token',
        })
    }
    expect(
        parseClientMessage(JSON.stringify({ ...fresh, requestResumeToken: 0 }))
    ).toEqual({
        error: 'join.requestResumeToken must be a boolean',
    })
    expect(
        parseClientMessage(
            JSON.stringify({ ...fresh, resumeToken: 'invalid!' })
        )
    ).toEqual({
        error: 'Invalid player resume token format',
    })
})

it('resumes the same identity and private history with its credential after disconnect', () => {
    const f = roomFixture()
    try {
        f.owner.send({ ...fresh, heroClass: 'ranger' })
        const first = f.owner.joined()
        const token = requireResumeToken(first.resumeToken)
        f.peer.send({ type: 'join', nickname: 'Сосед' })
        expect(f.peer.joined().resumeToken).toBeUndefined()
        expect(f.peer.joined().connectionToken).toBeUndefined()
        const actor = f.room.getCharacter(first.playerId)
        const peer = f.room.getCharacter(f.peer.joined().playerId)
        if (actor === undefined || peer === undefined) {
            throw new Error('Missing test actors')
        }
        peer.position = { ...actor.position }
        const item = createItemInstance('bone')
        actor.inventory.push(item)
        f.owner.send({ type: 'whisper', targetId: peer.id, text: 'До встречи' })
        f.resume.send({ type: 'join', nickname, resumeToken: token })
        expect(f.resume.last()).toMatchObject({
            type: 'error',
            code: 'resume_busy',
        })
        expect(actor.connected).toBe(true)
        expect(f.resume.initial()).toBeUndefined()

        f.room.handleClose(f.owner.socket)
        f.resume.send(fresh)
        expect(f.resume.last()).toMatchObject({
            type: 'error',
            code: 'name_taken',
        })
        f.resume.send({
            ...fresh,
            nickname: 'Другой персонаж',
            resumeToken: token,
        })
        expect(f.resume.last()).toMatchObject({
            type: 'error',
            code: 'resume_invalid',
        })
        f.resume.send({ ...fresh, resumeToken: token + 'x' })
        expect(f.resume.last()).toMatchObject({
            type: 'error',
            code: 'invalid_message',
        })
        f.resume.send({
            ...fresh,
            resumeToken: `${token.startsWith('A') ? 'B' : 'A'}${token.slice(1)}`,
        })
        expect(f.resume.last()).toMatchObject({
            type: 'error',
            code: 'resume_invalid',
        })
        expect(actor.connected).toBe(false)

        f.resume.send({
            type: 'join',
            nickname: nickname.toUpperCase(),
            resumeToken: token,
        })
        const resumed = f.resume.joined()
        expect(resumed.playerId).toBe(first.playerId)
        expect(resumed.resumeToken === token).toBe(true)
        expect(
            requireResumeToken(resumed.connectionToken) !==
                first.connectionToken
        ).toBe(true)
        expect(resumed.streamId).not.toBe(first.streamId)
        expect(f.room.getCharacter(first.playerId)).toBe(actor)
        expect(actor.connected).toBe(true)
        expect(actor.inventory).toContain(item)
        expect(resumed.snapshot.social?.privateMessages).toContainEqual(
            expect.objectContaining({ senderId: actor.id, text: 'До встречи' })
        )
        expect(JSON.stringify(f.peer.messages).includes(token)).toBe(false)
    } finally {
        f.room.stop()
    }
})

it('allows just one competing socket to replace an active owner and rotates its private proof', () => {
    const f = roomFixture()
    try {
        f.owner.send(fresh)
        const first = f.owner.joined()
        const resumeToken = requireResumeToken(first.resumeToken)
        const connectionToken = requireResumeToken(first.connectionToken)
        const replace = { ...fresh, resumeToken, connectionToken }
        const actor = f.room.getCharacter(first.playerId)
        if (actor === undefined) {
            throw new Error('Missing test actor')
        }
        expect(connectionToken === resumeToken).toBe(false)
        expect(JSON.stringify(first.snapshot).includes(connectionToken)).toBe(
            false
        )
        const before = f.peer.messages.length
        f.resume.send(replace)
        f.peer.send(replace)
        expect(f.owner.close).toHaveBeenCalledOnce()
        expect(f.peer.messages).toHaveLength(before + 1)
        expect(f.peer.last()).toMatchObject({
            type: 'error',
            code: 'resume_busy',
        })
        expect(f.peer.initial()).toBeUndefined()
        const second = f.resume.joined()
        const rotated = requireResumeToken(second.connectionToken)
        expect(rotated === connectionToken).toBe(false)
        expect(second.resumeToken === resumeToken).toBe(true)
        expect(second.playerId).toBe(first.playerId)
        expect(second.streamId).not.toBe(first.streamId)
        expect(JSON.stringify(f.peer.messages).includes(connectionToken)).toBe(
            false
        )
        expect(JSON.stringify(f.peer.messages).includes(rotated)).toBe(false)
        expect(JSON.stringify(f.owner.messages).includes(rotated)).toBe(false)

        f.resume.send({ type: 'move_input', axis: { x: 1, y: 0 } })
        f.resume.send(replace)
        expect(f.resume.last()).toMatchObject({ code: 'resume_busy' })
        const oldCount = f.owner.messages.length
        f.owner.send({ type: 'move_input', axis: { x: 0, y: 1 } })
        f.owner.send({ ...fresh, nickname: 'Старый сокет' })
        f.room.handleClose(f.owner.socket)
        expect(f.owner.messages).toHaveLength(oldCount)
        expect(actor.getMoveInput()).toEqual({ x: 1, y: 0 })
        expect(actor.connected).toBe(true)
        expect(actor.soul.controlSource).toBe('human')
        expect(f.resume.close).not.toHaveBeenCalled()

        f.peer.send({ ...replace, connectionToken: rotated })
        expect(f.peer.joined().playerId).toBe(first.playerId)
        expect(f.resume.close).toHaveBeenCalledOnce()
        expect(actor.getMoveInput()).toEqual({ x: 0, y: 0 })
    } finally {
        f.room.stop()
    }
})

it('rejects credentials from different owners and never treats a replacement as character creation', () => {
    const f = roomFixture()
    try {
        f.owner.send(fresh)
        f.peer.send({ ...fresh, nickname: 'Сосед' })
        const resumeToken = requireResumeToken(f.owner.joined().resumeToken)
        const connectionToken = requireResumeToken(
            f.owner.joined().connectionToken
        )
        const foreign = f.peer.joined()
        f.resume.send({
            ...fresh,
            resumeToken,
            connectionToken: requireResumeToken(foreign.connectionToken),
        })
        expect(f.resume.last()).toMatchObject({ code: 'resume_busy' })
        f.resume.send({
            ...fresh,
            connectionToken,
            resumeToken: requireResumeToken(foreign.resumeToken),
        })
        expect(f.resume.last()).toMatchObject({ code: 'resume_invalid' })
        f.resume.send({ ...fresh, nickname: 'Новый', connectionToken })
        expect(f.resume.last()).toMatchObject({ code: 'invalid_message' })
        f.resume.send({
            ...fresh,
            nickname: 'Новый',
            resumeToken,
            connectionToken,
        })
        expect(f.resume.last()).toMatchObject({ code: 'resume_invalid' })
        f.resume.send({
            ...fresh,
            createOnly: true,
            resumeToken,
            connectionToken,
        })
        expect(f.resume.last()).toMatchObject({ code: 'invalid_message' })
        expect(f.resume.initial()).toBeUndefined()
        expect(f.owner.close).not.toHaveBeenCalled()
        expect(f.peer.close).not.toHaveBeenCalled()
        f.resume.send({ ...fresh, nickname: 'Новый', createOnly: true })
        expect(f.resume.joined().playerId).toBe('player_3')
    } finally {
        f.room.stop()
    }
})

it('rejects a credential for a retired life without reserving another identity', () => {
    const f = roomFixture()
    try {
        f.owner.send(fresh)
        const first = f.owner.joined()
        const token = requireResumeToken(first.resumeToken)
        const actor = f.room.getCharacter(first.playerId)
        if (actor === undefined) {
            throw new Error('Missing test actor')
        }
        actor.applyDamage(actor.hp, f.room.gameplayNow())
        f.owner.send({ type: 'abandon_life' })
        expect(f.room.getCharacter(first.playerId)).toBeUndefined()

        f.resume.send({
            type: 'join',
            nickname,
            resumeToken: token,
            connectionToken: requireResumeToken(first.connectionToken),
        })
        expect(f.resume.last()).toMatchObject({
            type: 'error',
            code: 'resume_invalid',
        })
        expect(f.resume.initial()).toBeUndefined()
        f.resume.send(fresh)
        expect(f.resume.joined().playerId).toBe('player_2')
        expect(f.resume.joined().resumeToken === token).toBe(false)
    } finally {
        f.room.stop()
    }
})

function roomFixture() {
    vi.stubGlobal('Bun', { env: {} })
    const room = new GameRoom()
    const client = () => {
        const messages: ServerMessage[] = []
        const close = vi.fn()
        const socket = {
            close,
            send: (raw: string) =>
                messages.push(JSON.parse(raw) as ServerMessage),
        } as unknown as RoomSocket
        room.handleOpen(socket)
        const initial = () =>
            messages.findLast((message) => message.type === 'world_init')
        return {
            socket,
            close,
            messages,
            send: (message: ClientMessage) =>
                room.handleMessage(socket, JSON.stringify(message)),
            initial,
            joined: () => {
                const message = initial()
                if (message === undefined) {
                    throw new Error('Missing initial player snapshot')
                }
                return message
            },
            last: () => messages.at(-1),
        }
    }
    return { room, owner: client(), resume: client(), peer: client() }
}

function requireResumeToken(token: unknown): string {
    if (!isPlayerResumeToken(token)) {
        throw new Error('Missing valid player resume token')
    }
    return token
}
