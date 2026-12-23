import {
    type GameEventPayload,
    type GameLocale,
    type HeroClass,
    type JoinClientMessage,
    type MapSummary,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { setCharacterControlSource } from './characterSoul'
import {
    type CharacterController,
    NetworkPlayerController,
} from './controllers'
import { interruptEquipmentChange } from './equipmentChange'
import { cancelMagicChannel } from './magicState'
import { cancelMovementMode } from './movementActions'
import { prepareConstellationLayout } from './personalConstellationSky'
import {
    otherPlayerSocket,
    type PlayerCredentials,
    resolveJoin,
} from './playerResume'
import { cancelPrayerCast } from './prayerCancellation'
import {
    broadcastEvent,
    clearSnapshotStream,
    type RoomSocket,
    sendError,
} from './roomMessaging'
import { sendInitialRoomState } from './roomSnapshotPublication'
import { clearSocketViewport } from './roomViewport'
import { closeSnapshotSocket } from './snapshotStream'
import { parkCart } from './worldCart'

export interface JoinContext {
    closeChestViews?: (actorId: string) => void
    characters: Map<string, GameCharacter>
    connections: Map<RoomSocket, string | undefined>
    controllers: Map<string, CharacterController>
    createPlayer: (
        nickname: string,
        nicknameKey: string,
        archetype: GameCharacter['archetype'],
        heroClass: HeroClass | undefined
    ) => GameCharacter
    mapFor: (character: GameCharacter) => MapSummary
    nicknames: Map<string, string>
    credentials?: WeakMap<GameCharacter, PlayerCredentials>
    snapshotFor: (character: GameCharacter) => WorldSnapshot
    closeConversations?: (characterId: string) => void
    onJoined?: (socket: RoomSocket, locale: GameLocale) => void
    onAttached?: () => void
    onDetached?: (character: GameCharacter, now: number) => void
    now?: () => number
    tickMs: number
    clockResumeRevision?: () => number
}

export function joinRoom(
    context: JoinContext,
    ws: RoomSocket,
    message: JoinClientMessage
): string | undefined {
    const resolved = resolveJoin(context, ws, message)
    if ('code' in resolved) {
        sendError(ws, resolved.code)
        return
    }
    const { nicknameKey, existingCharacter, credentials, replacedSocket } =
        resolved
    const now = context.now ?? Date.now
    clearSocketViewport(ws)
    detachPreviousHero(context, ws, existingCharacter?.id, now())
    const character =
        existingCharacter ??
        context.createPlayer(
            message.nickname,
            nicknameKey,
            message.archetype ?? 'human',
            message.heroClass
        )
    attachPlayer(context, ws, character, replacedSocket, now())
    context.onJoined?.(ws, message.locale ?? 'ru')
    context.onAttached?.()
    if (!initializeJoinedPlayer(context, ws, character, now, credentials)) {
        return
    }
    if (replacedSocket !== undefined) {
        return character.id
    }
    broadcastEvent(
        context.connections.keys(),
        {
            actorId: character.id,
            kind: 'join',
        },
        now()
    )
    return character.id
}

function attachPlayer(
    context: JoinContext,
    ws: RoomSocket,
    character: GameCharacter,
    replacedSocket: RoomSocket | undefined,
    now: number
): void {
    if (replacedSocket !== undefined) {
        forgetSocket(context.connections, replacedSocket)
        context.closeChestViews?.(character.id)
        context.closeConversations?.(character.id)
        parkCart(character)
    }
    prepareConstellationLayout(character)
    character.tags.delete('offline')
    character.connected = true
    setCharacterControlSource(character, 'human')
    stopAndPublish(character, context.connections.keys(), now)
    context.controllers.set(character.id, new NetworkPlayerController())
    context.connections.set(ws, character.id)
    if (replacedSocket !== undefined) {
        // A synchronous close now sees only the new owner, never an empty room.
        try {
            replacedSocket.close(1000, 'Connection replaced')
        } catch {
            // The old transport may already be closed.
        }
    }
}

function detachPreviousHero(
    context: JoinContext,
    ws: RoomSocket,
    existingPlayerId: string | undefined,
    now: number
): void {
    const existingId = context.connections.get(ws)
    if (
        existingId !== undefined &&
        otherPlayerSocket(context.connections, existingId, ws) === undefined
    ) {
        context.closeChestViews?.(existingId)
        context.closeConversations?.(existingId)
        const existingCharacter = context.characters.get(existingId)
        stopAndPublish(existingCharacter, context.connections.keys(), now)
        if (
            existingCharacter !== undefined &&
            existingId !== existingPlayerId
        ) {
            markDetached(existingCharacter, now, context.onDetached)
        }
    }
}

export function stopCharacterMovement(
    character: GameCharacter | undefined,
    now = Date.now()
): GameEventPayload[] {
    if (character === undefined) {
        return []
    }
    interruptEquipmentChange(character, now)
    cancelCharacterControl(character)
    cancelMovementMode(character)
    character.setMoveInput({ x: 0, y: 0 })
    character.clearPath()
    return [
        ...cancelPrayerCast(character, now),
        ...cancelMagicChannel(character, now),
    ]
}

function forgetSocket(
    connections: Map<RoomSocket, string | undefined>,
    socket: RoomSocket
): void {
    connections.delete(socket)
    clearSocketViewport(socket)
    clearSnapshotStream(socket)
}

export function leaveRoom(
    connections: Map<RoomSocket, string | undefined>,
    characters: ReadonlyMap<string, GameCharacter>,
    socket: RoomSocket,
    closeChestViews: (actorId: string) => void,
    closeConversations?: (characterId: string) => void,
    now = Date.now(),
    onDetached?: JoinContext['onDetached']
): void {
    const playerId = connections.get(socket)
    forgetSocket(connections, socket)
    if (
        playerId === undefined ||
        otherPlayerSocket(connections, playerId, socket) !== undefined
    ) {
        return
    }
    closeChestViews(playerId)
    closeConversations?.(playerId)
    const player = characters.get(playerId)
    stopAndPublish(player, connections.keys(), now)
    if (player !== undefined) {
        markDetached(player, now, onDetached)
    }
    broadcastEvent(
        connections.keys(),
        { actorId: playerId, kind: 'leave' },
        now
    )
}

function markDetached(
    character: GameCharacter,
    now: number,
    onDetached: JoinContext['onDetached']
): void {
    parkCart(character)
    character.connected = false
    setCharacterControlSource(character, 'script')
    onDetached?.(character, now)
}

function stopAndPublish(
    character: GameCharacter | undefined,
    sockets: Iterable<RoomSocket>,
    now: number
): void {
    for (const event of stopCharacterMovement(character, now)) {
        broadcastEvent(sockets, event, now)
    }
}

function initializeJoinedPlayer(
    context: JoinContext,
    ws: RoomSocket,
    character: GameCharacter,
    now: () => number,
    credentials: PlayerCredentials | undefined
): boolean {
    const initialized = sendInitialRoomState(
        context,
        ws,
        character,
        credentials
    )
    if (initialized) {
        if (credentials !== undefined) {
            context.credentials?.set(character, credentials)
        }
        return true
    }
    leaveRoom(
        context.connections,
        context.characters,
        ws,
        (id) => context.closeChestViews?.(id),
        context.closeConversations,
        now(),
        context.onDetached
    )
    closeSnapshotSocket(ws)
    return false
}
