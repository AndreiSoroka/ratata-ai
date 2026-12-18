import {
    authoredMessage,
    type AuthoredTextKey,
    type GameEventPayload,
    type ServerMessage,
} from '@my-game-ratata/contracts'
import type { ServerWebSocket } from 'bun'

import { connectionMetrics } from '../network/connectionMetrics'
import type { GameCharacter } from './character'
import { canObserveRoomCharacter } from './characterSight'
import { resolveChatText } from './chat'
import type { NavigationService } from './navigation'
import { clearSnapshotStream } from './snapshotStreamState'
import { createSpeechEvent } from './speechReceipts'

export { sendSnapshot, sendWorldInit } from './snapshotStream'
export {
    clearSnapshotStream,
    requestSnapshotResync,
} from './snapshotStreamState'

export interface RoomSocketData {
    socketId: string
}

export type RoomSocket = ServerWebSocket<RoomSocketData>

export function send(ws: RoomSocket, message: ServerMessage): void {
    const payload = JSON.stringify(message)
    const result = ws.send(payload, true)
    connectionMetrics(ws)?.sent(payload, result)
}

export function sendObservedEvent(
    ws: RoomSocket,
    event: GameEventPayload,
    now: number
): void {
    if (
        event.textMessage !== undefined &&
        (event.kind === 'notice' ||
            event.kind === 'resource_gather' ||
            event.kind === 'tree_plant')
    ) {
        event = { ...event }
        delete event.text
    }
    send(ws, { type: 'event', serverTime: now, event })
}

const errorTextKeys = {
    archetype_mismatch: 'error.archetypeMismatch',
    debug_character_unavailable: 'error.debugCharacterUnavailable',
    invalid_message: 'error.invalidMessage',
    name_taken: 'error.nameTaken',
    not_joined: 'error.notJoined',
    resume_busy: 'error.resumeBusy',
    resume_invalid: 'error.resumeInvalid',
} as const satisfies Record<string, AuthoredTextKey>

export function sendError(
    ws: RoomSocket,
    code: keyof typeof errorTextKeys
): void {
    const key = errorTextKeys[code]
    send(ws, {
        code,
        textMessage: authoredMessage(key),
        type: 'error',
    })
}

export function broadcast(
    connections: Iterable<RoomSocket>,
    message: ServerMessage
): void {
    const payload = JSON.stringify(message)

    for (const ws of connections) {
        const result = ws.send(payload, true)
        connectionMetrics(ws)?.sent(payload, result)
    }
}

export function broadcastEvent(
    connections: Iterable<RoomSocket>,
    event: GameEventPayload,
    now = Date.now()
): void {
    broadcast(connections, {
        event,
        serverTime: now,
        type: 'event',
    })
}

export function broadcastChat(
    connections: Iterable<[RoomSocket, string | undefined]>,
    characters: ReadonlyMap<string, GameCharacter>,
    actor: GameCharacter,
    text: string,
    navigation?: NavigationService,
    now = Date.now()
): void {
    if (!actor.soul.canSpeak) {
        return
    }
    const speech = createSpeechEvent(actor, text)
    for (const [ws, playerId] of connections) {
        const observer =
            playerId === undefined ? undefined : characters.get(playerId)
        if (!canObserveRoomCharacter(observer, actor, navigation, now)) {
            continue
        }
        const visibleText = resolveChatText(actor, observer, text)

        send(ws, {
            event: {
                ...speech,
                text: visibleText,
            },
            serverTime: now,
            type: 'event',
        })
    }
}

export function openRoomSocket(
    connections: Map<RoomSocket, string | undefined>,
    socket: RoomSocket
): void {
    clearSnapshotStream(socket)
    connections.set(socket, undefined)
}
