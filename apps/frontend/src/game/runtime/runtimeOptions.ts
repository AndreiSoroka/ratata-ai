import type {
    CharacterArchetype,
    ClientMessage,
    GameEventPayload,
    HeroClass,
    SpeechTranslationServerMessage,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import type { ChatInputState } from './chatInput'
import type { GraphicsRecoveryState } from './runtimeGraphicsRecovery'

export interface RatataGameOptions {
    container: HTMLElement
    nickname: string
    createOnly?: boolean
    requestResumeToken?: boolean
    resumeToken?: string
    connectionToken?: string
    resumeIdentity?: { playerId: string; serverEpoch?: string | undefined }
    heroClass?: HeroClass
    archetype?: CharacterArchetype
    onCharacterClick?: (id: string) => void
    onCharacterDoubleClick?: (id: string) => void
    onCartographyPointClick?: (key: string) => void
    onCommand?: (message: ClientMessage) => void
    onEvent?: (event: GameEventPayload) => void
    onSpeechTranslation?: (translation: SpeechTranslationServerMessage) => void
    onChatState: (state: ChatInputState) => void
    onError: (message: string, code?: string) => void
    onDisconnected?: () => void
    onResumeToken?: (nickname: string, token: string, connectionToken?: string) => void
    onGraphicsRecovery?: (state: GraphicsRecoveryState | undefined) => void
    onMapError?: (message: string | null) => void
    onInventoryToggle: () => void
    onCharacterToggle?: () => void
    onContextAction?: () => void
    getChatTargetId?: () => string | undefined
    getChatFocusKey?: () => string | undefined
    onNotice?: (message: string | (() => string)) => void
    onDefeat?: () => void
    onSnapshot: (snapshot: WorldSnapshot, localPlayerId: string | undefined) => void
    onStatus: (message: string) => void
}
