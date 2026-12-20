import type {
    CharacterArchetype,
    CharacterSnapshot,
    HeroClass,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { plotFeedbackText } from '@my-game-ratata/contracts'
import { nextTick, type Ref, toRaw } from 'vue'

import { gameLocale, itemName, tGame } from '@/shared/lib/i18n'

import type { ChatInputState } from '../../../game/runtime/chatInput'
import { RatataGame } from '../../../game/runtime/ratataGame'
import type { GraphicsRecoveryState } from '../../../game/runtime/runtimeGraphicsRecovery'
import type GameplayOverlay from '../ui/GameplayOverlay.vue'
import { createOutcomeSounds } from './outcomeSounds'
import type { createTransientNotices } from './transientNotices'

interface AppRuntimeOptions {
    game: Ref<RatataGame | undefined>
    container: () => HTMLElement | undefined
    nickname: string
    createOnly?: boolean
    requestResumeToken: boolean
    resumeToken?: string | undefined
    onResumeToken?: (nickname: string, token: string) => void
    onJoinRejected?: (code: string | undefined) => void
    onJoinAccepted?: (character: CharacterSnapshot) => void
    heroClass: HeroClass | undefined
    archetype: CharacterArchetype | undefined
    gameplay: () => InstanceType<typeof GameplayOverlay> | undefined
    chatInput: Ref<ChatInputState>
    errorMessage: Ref<string>
    snapshot: Ref<WorldSnapshot | undefined>
    localPlayerId: Ref<string | undefined>
    isJoining: Ref<boolean>
    isStarted: Ref<boolean>
    status: Ref<string>
    graphicsRecovery: Ref<GraphicsRecoveryState | undefined>
    notices: ReturnType<typeof createTransientNotices>
    confirmDeath: () => void
    hotbarSession?: { clear: () => void }
    cleanupFailedJoin: () => void
    openNearbyMenu: (id?: string) => void
    openCartographyPoint: (key: string) => void
    characterApproach?: ReturnType<typeof import('./useCharacterApproach').useCharacterApproach>
    toggleInventory: () => void
    toggleCharacter?: () => void
    chatHistory?: ReturnType<typeof import('@/entities/chats').createChatHistoryStore>
}
export async function startAppRuntime(options: AppRuntimeOptions): Promise<void> {
    if (options.nickname.trim().length === 0 || options.isJoining.value) return
    options.errorMessage.value = ''
    options.isJoining.value = true
    options.isStarted.value = true
    await nextTick()
    const container = options.container()
    if (!container) {
        options.errorMessage.value = tGame('game.canvas.missingSurface')
        options.cleanupFailedJoin()
        return
    }
    const runtime = createAppRuntime(options, container)
    options.game.value = runtime
    await runtime.start().catch((error: unknown) => {
        if (toRaw(options.game.value) !== runtime) return
        console.warn('Game startup failed', error)
        options.errorMessage.value = tGame('game.canvas.failedStart')
        options.cleanupFailedJoin()
    })
}

const masteryStoneNoticeKeys = [
    'authored.world.debugMasteryAdvanced',
    'authored.world.debugFatZombieStarOpened',
    'authored.world.debugFatZombieComplete',
]

function createNoticeObserver(options: Pick<AppRuntimeOptions, 'game' | 'notices'>) {
    const outcomes = createOutcomeSounds()
    let noticeSession = ''

    return (snapshot: WorldSnapshot, playerId: string | undefined) => {
        const session = JSON.stringify([snapshot.serverEpoch ?? '', playerId])
        if (session !== noticeSession) {
            noticeSession = session
            options.notices.reset()
        }
        const adventure = snapshot.adventure
        const masteryStoneUsed = masteryStoneNoticeKeys.some(
            (key) => key === adventure?.noticeMessage?.key
        )
        if (!masteryStoneUsed) options.notices.observe('adventure', adventure)
        options.notices.observe('party', snapshot.party)
        observeConstruction(snapshot, options.notices)
        const cartography = snapshot.cartography?.notice
        if (cartography) {
            options.notices.observeReceipt(
                'cartography',
                cartography.id,
                () => cartography.text[gameLocale.value]
            )
        }
        observeCompletedExchange(snapshot, options.notices)
        const outcome = outcomes.observe(snapshot, playerId)
        if (outcome?.constellationNotice) {
            const { noticeId, render } = outcome.constellationNotice
            options.notices.observeReceipt('constellations', noticeId, render)
        }
        // Show the stone result when the same snapshot also contains a star discovery.
        if (masteryStoneUsed) options.notices.observe('adventure', adventure)
        if (outcome?.sound) options.game.value?.playUiSound(outcome.sound)
    }
}

function observeConstruction(snapshot: WorldSnapshot, notices: AppRuntimeOptions['notices']) {
    const result = snapshot.construction?.feedback
    if (result && !result.requestId.startsWith('preview-')) {
        notices.observeReceipt('construction', result.requestId, () =>
            plotFeedbackText(result, gameLocale.value, itemName)
        )
    }
}

function observeCompletedExchange(
    snapshot: WorldSnapshot,
    notices: AppRuntimeOptions['notices']
): void {
    const exchange = snapshot.social?.exchange
    if (exchange?.status === 'completed' && exchange.receiptId) {
        notices.observeReceipt('exchange', exchange.receiptId, () =>
            tGame('game.chat.exchangeCompleted')
        )
    }
}

function createAppRuntime(options: AppRuntimeOptions, container: HTMLElement): RatataGame {
    const observeNotices = createNoticeObserver(options)
    let accepted = false

    return new RatataGame({
        container,
        nickname: options.nickname.trim(),
        ...(options.createOnly === true ? { createOnly: true } : {}),
        requestResumeToken: options.requestResumeToken,
        ...(options.resumeToken === undefined ? {} : { resumeToken: options.resumeToken }),
        ...(options.onResumeToken === undefined ? {} : { onResumeToken: options.onResumeToken }),
        heroClass: options.heroClass,
        archetype: options.archetype,
        onGraphicsRecovery: (state) => {
            options.graphicsRecovery.value = state
        },
        onDefeat: () => {
            options.hotbarSession?.clear()
            options.confirmDeath()
        },
        onChatState: (state) => {
            options.chatInput.value = state
        },
        onError: (message, code) => {
            if (!accepted) options.onJoinRejected?.(code)
            options.errorMessage.value = message
            options.cleanupFailedJoin()
        },
        onMapError: (message) => {
            options.errorMessage.value = message ?? ''
        },
        onNotice: options.notices.show,
        onContextAction: () => options.openNearbyMenu(options.gameplay()?.selectedId),
        getChatTargetId: () => options.gameplay()?.selectedId,
        getChatFocusKey: () => options.gameplay()?.selectedKey,
        onCharacterClick: (id) => {
            const gameplay = options.gameplay()
            if (gameplay?.selectedId !== id) options.characterApproach?.stop()
            gameplay?.select(id)
        },
        onCharacterDoubleClick: (id) => void options.characterApproach?.begin(id),
        onCartographyPointClick: options.openCartographyPoint,
        onCommand: options.characterApproach?.command,
        onEvent: (event) => {
            options.chatHistory?.event(event)
            options.gameplay()?.receive(event)
        },
        onSpeechTranslation: (translation) => {
            options.chatHistory?.translate(translation)
            options.gameplay()?.translate(translation)
        },
        onInventoryToggle: options.toggleInventory,
        onCharacterToggle: options.toggleCharacter,
        onSnapshot: (snapshot, playerId) => {
            if (!accepted) {
                const player = snapshot.characters.find((character) => character.id === playerId)
                if (player) {
                    accepted = true
                    options.onJoinAccepted?.(player)
                }
            }
            options.chatHistory?.observe(snapshot, playerId)
            observeNotices(snapshot, playerId)
            options.snapshot.value = snapshot
            options.localPlayerId.value = playerId
            options.isJoining.value = false
        },
        onStatus: (status) => {
            options.status.value = status
        },
    })
}
