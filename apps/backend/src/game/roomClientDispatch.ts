import type {
    ClientMessage,
    JoinClientMessage,
} from '@my-game-ratata/contracts'

import { connectionMetrics } from '../network/connectionMetrics'
import type { GameCharacter } from './character'
import { parseClientMessage } from './messages'
import { replyToMotionPing } from './motionProbe'
import { plantingPreview } from './plantingPreview'
import {
    type ClientContext,
    handleCharacterMessage,
} from './roomClientMessages'
import {
    requestSnapshotResync,
    type RoomSocket,
    send,
    sendError,
} from './roomMessaging'
import { setSocketViewport } from './roomViewport'
import { snapshotStream } from './snapshotStreamState'
import {
    beginManualStopEpisode,
    hasMovementAxis,
    hasPendingManualStop,
    invalidateManualStop,
    replayStopCorrection,
    requestManualStop,
} from './stopCorrection'

function readSocketMessage(raw: unknown): string | undefined {
    if (typeof raw === 'string') {
        return raw
    }

    if (raw instanceof ArrayBuffer) {
        return Buffer.from(raw).toString('utf-8')
    }

    if (ArrayBuffer.isView(raw)) {
        return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString(
            'utf-8'
        )
    }

    return undefined
}

interface DispatchContext extends ClientContext {
    join(ws: RoomSocket, message: JoinClientMessage): void
    abandon(actor: GameCharacter): void
}
export function createRoomMessageHandler(
    context: () => DispatchContext,
    onDispatched: () => void
) {
    return (ws: RoomSocket, raw: unknown): void => {
        const current = context()
        // A replaced socket can still deliver queued frames, including a new join.
        if (!current.connections.has(ws)) {
            return
        }
        const text = readSocketMessage(raw)
        if (text === undefined) {
            sendError(ws, 'invalid_message')
            return
        }
        const { message, invalidStopCorrectionId, actionReceiptId } =
            parseClientMessage(text, current.room.hasLocation)
        if (message === undefined) {
            sendError(ws, 'invalid_message')
            return
        }
        if (message.type === 'connection_ping') {
            if (current.connections.get(ws) !== undefined) {
                send(ws, { type: 'connection_pong', id: message.id })
            }
            return
        }
        const now = current.room.gameplayNow()
        if (message.type === 'motion_ping') {
            if (current.characters.has(current.connections.get(ws) ?? '')) {
                if (message.diagnostics !== undefined) {
                    connectionMetrics(ws)?.observeBrowser(message.diagnostics)
                    if (message.diagnostics.hidden) {
                        return
                    }
                }
                replyToMotionPing(ws, message.id, now, current.room.realNow())
            }
            return
        }
        dispatchRoomClientMessage(
            current,
            ws,
            message,
            invalidStopCorrectionId,
            actionReceiptId,
            now
        )
        onDispatched()
    }
}

function dispatchRoomClientMessage(
    context: DispatchContext,
    ws: RoomSocket,
    message: Exclude<
        ClientMessage,
        { type: 'motion_ping' | 'connection_ping' }
    >,
    invalidStopCorrectionId: number | undefined,
    actionReceiptId: string | undefined,
    now: number
): void {
    if (message.type === 'join') {
        context.join(ws, message)
        return
    }
    const player = context.characters.get(context.connections.get(ws) ?? '')
    if (player === undefined) {
        sendError(ws, 'not_joined')
        return
    }
    if (handleSnapshotControl(ws, player, message, now)) {
        return
    }
    if (message.type === 'set_locale') {
        context.room.speechTranslations.setLocale(ws, message.locale)
        return
    }
    if (message.type === 'move_input') {
        dispatchMovementInput(
            context,
            ws,
            player,
            message,
            invalidStopCorrectionId,
            now
        )
        return
    }
    dispatchCharacterCommand(context, ws, player, message, now)
    if (actionReceiptId !== undefined) {
        snapshotStream(ws).actionReceipt = {
            playerId: player.id,
            id: actionReceiptId,
        }
    }
}

function dispatchCharacterCommand(
    context: DispatchContext,
    ws: RoomSocket,
    player: GameCharacter,
    message: ClientMessage,
    now: number
): void {
    if (
        ![
            'chat',
            'speech_activity',
            'plant_tree_preview',
            'cancel_control',
            'set_prayer_focus',
            'movement_mode',
        ].includes(message.type)
    ) {
        invalidateManualStop(player)
    }
    if (message.type === 'abandon_life') {
        context.abandon(player)
        return
    }
    if (message.type === 'use_portal') {
        context.room.publishEvents(
            context.room.requestPortalUse(player, message.endpointId, now)
        )
        return
    }
    if (message.type === 'plant_tree_preview') {
        const preview = plantingPreview(
            player,
            message,
            context.adventure,
            context.room.navigationFor(player),
            now
        )
        if (preview !== undefined) {
            send(ws, preview)
        }
        return
    }
    handleCharacterMessage(context, player, message, now)
}

function handleSnapshotControl(
    ws: RoomSocket,
    player: GameCharacter,
    message: ClientMessage,
    now: number
): boolean {
    if (message.type === 'set_viewport') {
        setSocketViewport(ws, player.id, player.locationId, message)
        return true
    }
    if (message.type === 'snapshot_resync') {
        requestSnapshotResync(ws, now)
        invalidateManualStop(player)
        return true
    }
    return false
}

function dispatchMovementInput(
    context: ClientContext,
    socket: RoomSocket,
    actor: GameCharacter,
    message: Extract<ClientMessage, { type: 'move_input' }>,
    invalidId: number | undefined,
    now: number
): void {
    if (hasMovementAxis(message.axis)) {
        if (hasPendingManualStop(actor)) {
            invalidateManualStop(actor)
        }
        handleCharacterMessage(context, actor, message, now)
        if (
            hasMovementAxis(actor.getMoveInput()) &&
            !context.room.social.exchanges.isPaused(actor.id)
        ) {
            beginManualStopEpisode(socket, actor)
        }
        return
    }
    const id = message.stopCorrection?.id ?? invalidId
    if (id !== undefined && replayStopCorrection(socket, actor, id)) {
        return
    }
    const wasMoving = hasMovementAxis(actor.getMoveInput())
    handleCharacterMessage(context, actor, message, now)
    requestManualStop(
        socket,
        actor,
        wasMoving,
        message.stopCorrection,
        invalidId,
        now
    )
}
