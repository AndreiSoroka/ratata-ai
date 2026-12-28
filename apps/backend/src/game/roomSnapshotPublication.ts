import { CONTRACT_PROTOCOL_VERSION } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { projectMovementPresentation } from './movementPresentation'
import type { PlayerCredentials } from './playerResume'
import type { NonOwnerSnapshots } from './queries'
import type { JoinContext } from './roomIdentity'
import { type RoomSocket, sendSnapshot, sendWorldInit } from './roomMessaging'
import type { SimulationContext } from './roomSimulation'
import { socketViewport } from './roomViewport'
import { snapshotStream } from './snapshotStreamState'
import {
    recordStopCorrectionAnchor,
    resetStopCorrectionStream,
} from './stopCorrection'
import { ownerStopCorrection } from './stopCorrectionJournal'
import { projectViewport } from './viewportProjection'

export function publishRoomSnapshots(
    context: SimulationContext,
    motionDeadlines: ReadonlyMap<string, number>
): void {
    // Only reuse raw non-owner data during this synchronous broadcast.
    const nonOwnerSnapshots: NonOwnerSnapshots | undefined =
        context.connections.size > 1 ? new Map() : undefined
    for (const [ws, id] of context.connections) {
        if (id === undefined) {
            continue
        }
        const actor = context.characters.get(id)
        const locationId = actor?.locationId
        const viewport = socketViewport(ws, id, locationId)
        sendSnapshot(
            ws,
            () => {
                const snapshot = projectMovementPresentation(
                    projectViewport(
                        context.snapshot(
                            context.now,
                            locationId,
                            id,
                            nonOwnerSnapshots
                        ),
                        viewport,
                        id
                    ),
                    motionDeadlines
                )
                if (actor === undefined) {
                    return snapshot
                }
                const action = snapshotStream(ws).actionReceipt
                const ownerView =
                    action?.playerId === actor.id
                        ? { ...snapshot, actionReceiptId: action.id }
                        : snapshot
                const stopCorrection = ownerStopCorrection(ws, actor)
                return stopCorrection === undefined
                    ? ownerView
                    : { ...ownerView, stopCorrection }
            },
            {
                playerId: id,
                stepMs: context.deltaMs,
                clockResumeRevision: context.room.clockResumeRevision(),
                ...(actor === undefined
                    ? {}
                    : {
                          onSent: (reference, at) =>
                              recordStopCorrectionAnchor(
                                  ws,
                                  actor,
                                  reference,
                                  at
                              ),
                      }),
            }
        )
    }
}

export function sendInitialRoomState(
    context: Pick<
        JoinContext,
        'mapFor' | 'snapshotFor' | 'tickMs' | 'clockResumeRevision'
    >,
    socket: RoomSocket,
    character: GameCharacter,
    credentials?: PlayerCredentials
): boolean {
    resetStopCorrectionStream(socket, character)
    delete snapshotStream(socket).actionReceipt
    return sendWorldInit(
        socket,
        {
            map: context.mapFor(character),
            playerId: character.id,
            ...credentials,
            protocolVersion: CONTRACT_PROTOCOL_VERSION,
            snapshot: context.snapshotFor(character),
            tickMs: context.tickMs,
            type: 'world_init',
        },
        {
            clockResumeRevision: context.clockResumeRevision?.() ?? 0,
            onSent: (reference, at) =>
                recordStopCorrectionAnchor(socket, character, reference, at),
        }
    )
}
