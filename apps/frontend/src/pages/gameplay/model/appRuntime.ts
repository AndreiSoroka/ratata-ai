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
import type { RatataGameOptions } from '../../../game/runtime/runtimeOptions'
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
    resumeIdentity?: RatataGameOptions['resumeIdentity']
    onResumeToken?: (nickname: string, token: string) => void
    onJoinRejected?: (code: string | undefined) => void
    onJoinAccepted: (character: CharacterSnapshot, serverEpoch: string | undefined) => boolean
    onDisconnected: () => void
    onMapReady: () => void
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
    cleanupFailedJoin: (code?: string) => void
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
    if (!options.isJoining.value) return
    const container = options.container()
    if (!container) {
        options.errorMessage.value = tGame('game.canvas.missingSurface')
        options.cleanupFailedJoin()
        return
    }
    const runtime = createAppRuntime(options, container)
    options.game.value = runtime
    try {
        await runtime.start()
    } catch {
        if (toRaw(options.game.value) !== runtime) return
        options.errorMessage.value = tGame('game.canvas.failedStart')
        options.cleanupFailedJoin()
    }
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

    // Cancel callbacks from a previous connection before its teardown can affect the next one.
    function current<T extends unknown[]>(callback: (...args: T) => void) {
        return (...args: T) => {
            if (toRaw(options.game.value) === runtime) callback(...args)
        }
    }

    const runtime = new RatataGame({
        container,
        ...joinOptions(options),
        onResumeToken: current((name, token) => options.onResumeToken?.(name, token)),
        onDisconnected: current(options.onDisconnected),
        onGraphicsRecovery: current((state) => {
            options.graphicsRecovery.value = state
        }),
        onDefeat: current(() => {
            options.hotbarSession?.clear()
            options.confirmDeath()
        }),
        onChatState: current((state) => {
            options.chatInput.value = state
        }),
        onError: current((message, code) => {
            options.errorMessage.value = message
            if (accepted) return
            options.onJoinRejected?.(code)
            options.cleanupFailedJoin(code)
        }),
        onMapError: current((message) => {
            options.errorMessage.value = message ?? ''
        }),
        onNotice: current(options.notices.show),
        onContextAction: current(() => options.openNearbyMenu(options.gameplay()?.selectedId)),
        getChatTargetId: () => options.gameplay()?.selectedId,
        getChatFocusKey: () => options.gameplay()?.selectedKey,
        onCharacterClick: current((id) => {
            const gameplay = options.gameplay()
            if (gameplay?.selectedId !== id) options.characterApproach?.stop()
            gameplay?.select(id)
        }),
        onCharacterDoubleClick: current((id) => void options.characterApproach?.begin(id)),
        onCartographyPointClick: current(options.openCartographyPoint),
        onCommand: current((message) => options.characterApproach?.command(message)),
        onEvent: current((event) => {
            options.chatHistory?.event(event)
            options.gameplay()?.receive(event)
        }),
        onSpeechTranslation: current((translation) => {
            options.chatHistory?.translate(translation)
            options.gameplay()?.translate(translation)
        }),
        onInventoryToggle: current(options.toggleInventory),
        onCharacterToggle: current(() => options.toggleCharacter?.()),
        onSnapshot: current((snapshot, playerId) => {
            if (!accepted) {
                const player = snapshot.characters.find((character) => character.id === playerId)
                if (!player || !options.onJoinAccepted(player, snapshot.serverEpoch)) return
                accepted = true
            }
            options.chatHistory?.observe(snapshot, playerId)
            observeNotices(snapshot, playerId)
            options.snapshot.value = snapshot
            options.localPlayerId.value = playerId
            options.isJoining.value = false
        }),
        onStatus: current((status) => {
            options.status.value = status
            if (status === 'Connected') options.onMapReady()
        }),
    })
    return runtime
}

function joinOptions(options: AppRuntimeOptions) {
    return {
        nickname: options.nickname.trim(),
        ...(options.createOnly === true ? { createOnly: true } : {}),
        requestResumeToken: options.requestResumeToken,
        ...(options.resumeToken === undefined ? {} : { resumeToken: options.resumeToken }),
        ...(options.resumeIdentity && { resumeIdentity: options.resumeIdentity }),
        heroClass: options.heroClass,
        archetype: options.archetype,
    }
}
