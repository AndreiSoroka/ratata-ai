import { randomBytes, timingSafeEqual } from 'node:crypto'

import {
    isPlayerResumeToken,
    type JoinClientMessage,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { normalizeNickname } from './identity'
import type { JoinContext } from './roomIdentity'
import type { RoomSocket } from './roomMessaging'

export interface PlayerCredentials {
    resumeToken: string
    connectionToken: string
}

interface ResolvedJoin {
    nicknameKey: string
    credentials: PlayerCredentials | undefined
    replacedSocket: RoomSocket | undefined
    existingCharacter: GameCharacter | undefined
}

interface RejectedJoin {
    code: 'archetype_mismatch' | 'name_taken' | 'resume_invalid' | 'resume_busy'
}

export function resolveJoin(
    context: JoinContext,
    ws: RoomSocket,
    message: JoinClientMessage
): ResolvedJoin | RejectedJoin {
    const nicknameKey = normalizeNickname(message.nickname)
    const existingId = context.nicknames.get(nicknameKey)
    const existingCharacter =
        existingId === undefined
            ? undefined
            : context.characters.get(existingId)
    const saved =
        existingCharacter === undefined
            ? undefined
            : context.credentials?.get(existingCharacter)
    const replacedSocket =
        existingId === undefined
            ? undefined
            : otherPlayerSocket(context.connections, existingId, ws)
    const rejectedResume = checkResume(
        message,
        saved,
        replacedSocket,
        existingCharacter
    )
    if (rejectedResume !== undefined) {
        return rejectedResume
    }
    // A duplicate handover on the winning socket must not rotate its proof again.
    if (
        message.connectionToken !== undefined &&
        existingId !== undefined &&
        context.connections.get(ws) === existingId
    ) {
        return { code: 'resume_busy' }
    }
    if (
        createOnlyNameTaken(context.characters, nicknameKey, message.createOnly)
    ) {
        return { code: 'name_taken' }
    }
    if (changesArchetype(message.archetype, existingCharacter)) {
        return { code: 'archetype_mismatch' }
    }
    return {
        nicknameKey,
        existingCharacter,
        replacedSocket,
        credentials: issueCredentials(context, message, saved),
    }
}

function changesArchetype(
    requested: JoinClientMessage['archetype'],
    actor: GameCharacter | undefined
): boolean {
    return (
        requested !== undefined &&
        actor !== undefined &&
        requested !== actor.archetype
    )
}

function checkResume(
    message: JoinClientMessage,
    saved: PlayerCredentials | undefined,
    replacedSocket: RoomSocket | undefined,
    actor: GameCharacter | undefined
): RejectedJoin | undefined {
    if (message.resumeToken === undefined) {
        if (message.connectionToken !== undefined) {
            return { code: 'resume_invalid' }
        }
        return saved !== undefined || replacedSocket !== undefined
            ? { code: 'name_taken' }
            : undefined
    }
    if (
        saved === undefined ||
        actor?.tags.has('state.retired') === true ||
        !matchesToken(saved.resumeToken, message.resumeToken)
    ) {
        return { code: 'resume_invalid' }
    }
    // A close can arrive before the retry. Only a live owner needs replacing.
    if (
        replacedSocket !== undefined &&
        !matchesToken(saved.connectionToken, message.connectionToken)
    ) {
        return { code: 'resume_busy' }
    }
    return undefined
}

function matchesToken(saved: string, supplied: string | undefined): boolean {
    return (
        isPlayerResumeToken(supplied) &&
        timingSafeEqual(Buffer.from(saved), Buffer.from(supplied))
    )
}

function issueCredentials(
    context: JoinContext,
    message: JoinClientMessage,
    saved: PlayerCredentials | undefined
): PlayerCredentials | undefined {
    if (
        context.credentials === undefined ||
        (saved === undefined && message.requestResumeToken !== true)
    ) {
        return undefined
    }
    return {
        resumeToken:
            saved?.resumeToken ?? randomBytes(32).toString('base64url'),
        connectionToken: randomBytes(32).toString('base64url'),
    }
}

function createOnlyNameTaken(
    characters: ReadonlyMap<string, GameCharacter>,
    nicknameKey: string,
    createOnly: boolean | undefined
): boolean {
    return (
        createOnly === true &&
        [...characters.values()].some(
            (character) => normalizeNickname(character.nickname) === nicknameKey
        )
    )
}

export function otherPlayerSocket(
    connections: Map<RoomSocket, string | undefined>,
    playerId: string,
    exceptWs: RoomSocket
): RoomSocket | undefined {
    for (const [connection, connectedPlayerId] of connections) {
        if (connection !== exceptWs && connectedPlayerId === playerId) {
            return connection
        }
    }
    return undefined
}
