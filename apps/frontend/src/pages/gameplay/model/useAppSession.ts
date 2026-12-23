import type { WorldSnapshot } from '@my-game-ratata/contracts'
import { nextTick, onBeforeUnmount, type Ref } from 'vue'

import type { ChatInputState } from '../../../game/runtime/chatInput'
import type { RatataGame } from '../../../game/runtime/ratataGame'
import type { GraphicsRecoveryState } from '../../../game/runtime/runtimeGraphicsRecovery'
import { recoverFailedJoin } from './failedJoin'
import type { TransientNotices } from './transientNotices'
import type { useAppChat } from './useAppChat'

interface AppSessionOptions {
    gameMenu: { open: Ref<boolean> }
    characterOpen?: Ref<boolean>
    notices: TransientNotices
    chatHistory: ReturnType<typeof useAppChat>['chatHistory']
    hotbarSession: { clear: () => void }
    testInterface: { api: { stop: () => void }; dispose: () => void } | undefined
    defeated: Ref<boolean>
    errorMessage: Ref<string>
    isJoining: Ref<boolean>
    localPlayerId: Ref<string | undefined>
    game: Ref<RatataGame | undefined>
    snapshot: Ref<WorldSnapshot | undefined>
    inventoryOpen: Ref<boolean>
    planting: Ref<boolean>
    chatInput: Ref<ChatInputState>
    isStarted: Ref<boolean>
    status: Ref<string>
    graphicsRecovery: Ref<GraphicsRecoveryState | undefined>
}
export function useAppSession(options: AppSessionOptions) {
    function stopRuntime(reason?: 'logout' | 'recovery'): void {
        const game = options.game.value
        options.game.value = undefined
        options.isJoining.value = false
        if (reason === 'logout' && options.localPlayerId.value && !options.defeated.value)
            game?.stop('logout')
        else game?.stop()
    }
    function clearHistory(): void {
        options.notices.reset()
        options.chatHistory.session(undefined, undefined)
    }
    function resetGameSession(reason?: 'logout' | 'recovery'): void {
        const recovering = reason === 'recovery'
        options.gameMenu.open.value = false
        if (options.characterOpen) options.characterOpen.value = false
        if (recovering) {
            options.notices.show('')
            options.chatHistory.suspend()
        } else clearHistory()
        stopRuntime(reason)
        options.snapshot.value = undefined
        options.localPlayerId.value = undefined
        options.graphicsRecovery.value = undefined
        options.inventoryOpen.value = false
        options.planting.value = false
        options.chatInput.value = { active: false, draft: '', maxLength: 100 }
        if (!recovering) options.isStarted.value = false
        options.status.value = recovering ? 'Disconnected' : 'Ready'
    }
    function leaveSession(focusId: string, reason?: 'logout'): void {
        if (focusId === 'hero-class') options.hotbarSession.clear()
        options.testInterface?.api.stop()
        resetGameSession(reason)
        options.defeated.value = false
        options.errorMessage.value = ''
        void nextTick(() => {
            const target =
                document.getElementById(focusId) ??
                (focusId === 'hero-class'
                    ? document.getElementById('character-archetype')
                    : undefined)
            target?.focus()
        })
    }
    onBeforeUnmount(() => {
        clearHistory()
        options.testInterface?.dispose()
        stopRuntime()
    })
    return {
        leaveSession,
        disconnect: () => {
            options.testInterface?.api.stop()
            resetGameSession('recovery')
            options.errorMessage.value = ''
        },
        cleanupFailedJoin: () =>
            recoverFailedJoin(options.isJoining, options.localPlayerId.value, resetGameSession),
    }
}
