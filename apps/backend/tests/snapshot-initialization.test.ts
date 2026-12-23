import { describe, expect, it, vi } from 'vitest'

import type { GameCharacter } from '../src/game/character'
import type { CharacterController } from '../src/game/controllers'
import { type JoinContext, joinRoom, leaveRoom } from '../src/game/roomIdentity'
import { type RoomSocket, sendSnapshot } from '../src/game/roomMessaging'
import { snapshotStream } from '../src/game/snapshotStreamState'
import { initialMessage, streamFixture } from './snapshotStreamFixture'

function joiningFixture() {
    const f = streamFixture()
    const observer = streamFixture('observer')
    const connections = new Map<RoomSocket, string | undefined>([
        [f.socket, undefined],
        [observer.socket, undefined],
    ])
    const characters = new Map<string, GameCharacter>()
    const nicknames = new Map<string, string>()
    const context: JoinContext = {
        characters,
        connections,
        nicknames,
        controllers: new Map<string, CharacterController>(),
        createPlayer: (_nickname, key) => {
            characters.set(f.actor.id, f.actor)
            nicknames.set(key, f.actor.id)
            return f.actor
        },
        mapFor: () => initialMessage(f.snapshot()).map,
        snapshotFor: () => f.snapshot(),
        tickMs: 50,
        now: () => 1000,
        closeChestViews: vi.fn(),
        closeConversations: vi.fn(),
    }
    const join = (createOnly = false) =>
        joinRoom(context, f.socket, {
            type: 'join',
            nickname: 'Hero',
            createOnly,
        })
    return { ...f, context, join, observer }
}

function replaceSocket(sendStatus: number) {
    const f = joiningFixture()
    const next = streamFixture('replacement')
    f.context.credentials = new WeakMap()
    f.context.onDetached = vi.fn()
    const join = {
        type: 'join',
        nickname: 'Hero',
        requestResumeToken: true,
    } as const
    joinRoom(f.context, f.socket, join)
    const first = f.frames[0]
    if (
        first?.type !== 'world_init' ||
        first.resumeToken === undefined ||
        first.connectionToken === undefined
    ) {
        throw new Error('Missing initial credentials')
    }
    f.context.connections.set(next.socket, undefined)
    next.send.mockReturnValueOnce(sendStatus)
    const resume = { ...join, resumeToken: first.resumeToken }
    const replace = { ...resume, connectionToken: first.connectionToken }
    joinRoom(f.context, next.socket, replace)
    return { ...f, next, resume, replace }
}

describe('initial world state acceptance', () => {
    it('closes the old views without a presence change when the socket is replaced', () => {
        const f = replaceSocket(1)
        expect(f.context.connections.has(f.socket)).toBe(false)
        expect(f.context.connections.get(f.next.socket)).toBe(f.actor.id)
        expect(snapshotStream(f.socket).baseline).toBeUndefined()
        expect(f.context.closeChestViews).toHaveBeenCalledExactlyOnceWith(
            f.actor.id
        )
        expect(f.context.closeConversations).toHaveBeenCalledExactlyOnceWith(
            f.actor.id
        )
        expect(f.context.onDetached).not.toHaveBeenCalled()
        expect(f.actor.connected).toBe(true)
        expect(f.observer.frames).toHaveLength(1)
    })

    it('performs ordinary disconnect on an undeliverable replacement world_init and permits a retry', () => {
        const f = replaceSocket(0)
        expect(f.context.connections.has(f.socket)).toBe(false)
        expect(f.context.connections.has(f.next.socket)).toBe(false)
        expect(f.close).toHaveBeenCalledOnce()
        expect(f.next.close).toHaveBeenCalledOnce()
        expect(snapshotStream(f.socket).baseline).toBeUndefined()
        expect(f.context.onDetached).toHaveBeenCalledExactlyOnceWith(
            f.actor,
            1000
        )
        expect(f.actor.connected).toBe(false)
        joinRoom(f.context, f.observer.socket, f.resume)
        expect(f.context.connections.get(f.observer.socket)).toBe(f.actor.id)
        expect(f.actor.connected).toBe(true)
    })

    it('can retry a lost welcome with the previous proof only after its replacement disconnects', () => {
        const f = replaceSocket(1)
        joinRoom(f.context, f.observer.socket, f.replace)
        expect(f.observer.last()).toMatchObject({
            type: 'error',
            code: 'resume_busy',
        })
        leaveRoom(
            f.context.connections,
            f.context.characters,
            f.next.socket,
            () => undefined
        )
        joinRoom(f.context, f.observer.socket, f.replace)
        expect(f.context.connections.get(f.observer.socket)).toBe(f.actor.id)
        expect(f.actor.connected).toBe(true)
    })

    it.each([0, 'throw'] as const)(
        'performs ordinary leave cleanup after rejected initialization (%s)',
        (result) => {
            const f = joiningFixture()
            if (result === 'throw') {
                f.send.mockImplementation(() => {
                    throw new Error('closed')
                })
            } else {
                f.send.mockReturnValue(result)
            }
            f.join()
            expect(f.context.connections.has(f.socket)).toBe(false)
            expect(f.actor.connected).toBe(false)
            expect(f.actor.soul.controlSource).toBe('script')
            expect(f.context.closeChestViews).toHaveBeenCalledOnce()
            expect(f.context.closeConversations).toHaveBeenCalledOnce()
            expect(f.close).toHaveBeenCalledOnce()
            expect(snapshotStream(f.socket).baseline).toBeUndefined()
            expect(
                f.observer.frames.some(
                    (message) =>
                        message.type === 'event' &&
                        message.event.kind === 'join'
                )
            ).toBe(false)
        }
    )

    it('reinitializes successful rejoin but preserves the stream on an invalid join', () => {
        const f = joiningFixture()
        f.join()
        const { streamId: original } = snapshotStream(f.socket)
        expect(f.frames[0]).toMatchObject({
            type: 'world_init',
            streamId: original,
            seq: 0,
        })
        f.join(true)
        expect(f.last()).toMatchObject({ type: 'error', code: 'name_taken' })
        expect(snapshotStream(f.socket)).toMatchObject({
            streamId: original,
            seq: 0,
        })
        f.join()
        const { streamId: rejoined } = snapshotStream(f.socket)
        expect(rejoined).toBeGreaterThan(original)
        expect(snapshotStream(f.socket).seq).toBe(0)
        sendSnapshot(f.socket, () => f.snapshot(2), {
            playerId: f.actor.id,
            stepMs: 50,
        })
        expect(f.last()).toMatchObject({
            type: 'snapshot_delta',
            streamId: rejoined,
            baseSeq: 0,
            seq: 1,
        })
        leaveRoom(
            f.context.connections,
            f.context.characters,
            f.socket,
            () => undefined
        )
        expect(snapshotStream(f.socket).baseline).toBeUndefined()
    })
})
