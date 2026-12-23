import type { JoinClientMessage } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { EchoController } from './echoController'
import type { PartyService } from './parties'
import type { GameRoom } from './room'
import { type JoinContext, joinRoom, leaveRoom } from './roomIdentity'
import { openRoomSocket, type RoomSocket, sendError } from './roomMessaging'
import { createRoomPlayerFactory } from './roomPlayer'
import type { WorldLocations } from './worldLocations'

interface PlayerConnections extends Pick<
    JoinContext,
    | 'characters'
    | 'connections'
    | 'controllers'
    | 'nicknames'
    | 'tickMs'
    | 'closeConversations'
> {
    room: GameRoom
    refreshPresence: () => void
    parties: () => PartyService
    world: () => WorldLocations
}

function playerIdentity(context: PlayerConnections) {
    const { room, world, characters, controllers, nicknames } = context
    const now = room.gameplayNow
    const closeChestViews = (id: string) => world().closeChestViews(id)
    const onDetached = (
        actor: GameCharacter,
        at: number,
        logout = false
    ): void => {
        if (logout) {
            context.parties().leave(actor.id, at)
        } else {
            context.parties().disconnect(actor.id, room.realNow())
        }
        controllers.set(
            actor.id,
            new EchoController(actor, at, room.scenarios.running(actor.id))
        )
    }
    const identity: JoinContext = {
        ...context,
        onAttached: context.refreshPresence,
        credentials: new WeakMap(),
        createPlayer: createRoomPlayerFactory(
            characters,
            nicknames,
            () => room.navigation,
            () => room.refreshPrayerAuraEnvironment(),
            now
        ),
        mapFor: (actor) => room.navigationFor(actor).summary,
        snapshotFor: (actor) =>
            room.snapshot(now(), actor.locationId, actor.id),
        onJoined: (socket, locale) =>
            room.speechTranslations.joined(socket, locale),
        now,
        clockResumeRevision: room.clockResumeRevision,
        closeChestViews,
        onDetached,
    }
    return { identity, closeChestViews, onDetached }
}

export function createRoomPlayerConnections(context: PlayerConnections) {
    const { connections, characters, room, parties } = context
    const { identity, closeChestViews, onDetached } = playerIdentity(context)
    return {
        open: (ws: RoomSocket): void => {
            openRoomSocket(connections, ws)
        },
        join(ws: RoomSocket, message: JoinClientMessage): void {
            if (
                room.profile !== 'debug' &&
                message.archetype !== undefined &&
                message.archetype !== 'human'
            ) {
                sendError(ws, 'debug_character_unavailable')
                return
            }
            // A join can arrive on the deadline, before the next room tick.
            parties().expireDisconnected(room.realNow(), room.gameplayNow())
            const previousId = connections.get(ws)
            const id = joinRoom(identity, ws, message)
            if (id === undefined) {
                return
            }
            parties().reconnected(id)
            // A failed world_init is a disconnect, not a confirmed switch.
            if (previousId !== undefined && previousId !== id) {
                parties().leave(previousId, room.gameplayNow())
            }
        },
        leave: (ws: RoomSocket, logout = false): void => {
            if (!connections.has(ws)) {
                return
            }
            leaveRoom(
                connections,
                characters,
                ws,
                closeChestViews,
                context.closeConversations,
                room.gameplayNow(),
                (actor, at) => onDetached(actor, at, logout)
            )
            context.refreshPresence()
        },
    }
}
