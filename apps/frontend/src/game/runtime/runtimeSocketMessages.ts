import type {
    GameEventPayload,
    GameLocale,
    MapSummary,
    PlantTreePreview,
    ServerMessage,
    SpeechTranslationServerMessage,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { tGame, tLocalized } from '@/shared/lib/i18n'

import type { RatataGameOptions } from './runtimeOptions'
import type { SnapshotReference } from './runtimeSnapshotStream'

export interface RuntimeSocketHandlers extends Pick<
    RatataGameOptions,
    'resumeIdentity' | 'onDisconnected'
> {
    isStopped: () => boolean
    onError: (message: string, code?: string) => void
    onEvent: (event: GameEventPayload, serverTime: number) => void
    onSpeechTranslation?: (translation: SpeechTranslationServerMessage) => void
    getLocale?: () => GameLocale
    onSnapshot: (snapshot: WorldSnapshot, reference: SnapshotReference) => void
    onStreamReset?: (snapshot?: WorldSnapshot) => void
    onSnapshotInvalidated?: () => void
    onPlantingPreview?: (preview: PlantTreePreview) => void
    onStatus: (message: string) => void
    onWorldInit: (
        playerId: string,
        snapshot: WorldSnapshot,
        map: MapSummary,
        reference: SnapshotReference,
        tickMs: number,
        resumeToken?: string
    ) => void
}

export type SocketErrorMessage = Extract<ServerMessage, { type: 'error' }>

export function parseSocketMessage(data: string): ServerMessage | undefined {
    try {
        const message = JSON.parse(data) as ServerMessage
        return message !== null && typeof message === 'object' ? message : undefined
    } catch {
        return undefined
    }
}

export function socketErrorText(message: SocketErrorMessage): string {
    if (message.textMessage !== undefined) return tLocalized(message.textMessage)
    switch (message.code) {
        case 'name_taken':
            return tGame('game.canvas.nameTaken')
        case 'resume_busy':
            return tGame('game.canvas.resumeBusy')
        case 'resume_invalid':
            return tGame('game.canvas.resumeInvalid')
        case 'not_joined':
            return tGame('game.canvas.notJoined')
        default:
            console.warn('Game server command failed', message.code, message.message)
            return tGame('game.canvas.commandFailed')
    }
}
