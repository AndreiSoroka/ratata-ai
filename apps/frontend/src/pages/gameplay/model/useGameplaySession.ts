import type { CharacterArchetype, HeroClass, WorldSnapshot } from '@my-game-ratata/contracts'
import { type Ref, ref, shallowRef } from 'vue'

import { heroClassTheme } from '@/entities/character-window'
import { provideDarkPanelTheme } from '@/shared/ui/theme'

import { useHeroName } from '../../../game/names/useHeroName'
import type { RatataGame } from '../../../game/runtime/ratataGame'
import type { GraphicsRecoveryState } from '../../../game/runtime/runtimeGraphicsRecovery'
import { useGameTestControls } from '../../../game/testing/useGameTestControls'
import type GameplayOverlay from '../ui/GameplayOverlay.vue'
import type GameWindows from '../ui/GameWindows.vue'
import type NearbyInteraction from '../ui/NearbyInteraction.vue'
import { startAppRuntime } from './appRuntime'
import { useConnectionRecovery } from './connectionRecovery'
import { provideHotbarSession } from './hotbarSession'
import { createTransientNotices } from './transientNotices'
import { useAppChat } from './useAppChat'
import { useAppSession } from './useAppSession'
import { useAppWindows } from './useAppWindows'
import { useCharacterApproach } from './useCharacterApproach'
import { useCharacterEntry } from './useCharacterEntry'
import { useCharacterViews } from './useCharacterViews'
import { useChestSession } from './useChestSession'
import { useInventoryUi } from './useInventoryUi'
import { useLifeChoice } from './useLifeChoice'

export function useGameplaySession(
    isStarted: Ref<boolean>,
    canEnterWorld: () => Promise<boolean>,
    debugCharacterSelection: () => boolean
) {
    const state = useGameplayState(isStarted)
    const { heroName, heroClass, archetype } = state
    const entry = useCharacterEntry({
        heroName,
        canEnterWorld,
        selectedCharacter: () => ({ archetype: archetype.value, heroClass: heroClass.value }),
        debugCharacterSelection,
        started: () => isStarted.value,
        activate: (request) =>
            startAppRuntime({
                ...state,
                ...request,
                onJoinAccepted: (player, epoch) => {
                    if (!recovery.accept()) return false
                    archetype.value = player.archetype
                    request.onJoinAccepted(player, epoch)
                    return true
                },
                onDisconnected: recovery.disconnected,
                onMapReady: recovery.ready,
                container: () => state.gameHost.value,
                gameplay: () => state.gameplay.value,
                characterApproach,
                confirmDeath: () => {
                    entry.retireCharacter()
                    life.confirmDeath()
                },
                cleanupFailedJoin: request.resumeIdentity
                    ? recovery.failed
                    : session.cleanupFailedJoin,
                ...windows,
            }),
    })
    const recovery = useConnectionRecovery({
        reconnect: entry.reconnect,
        stop: () => {
            characterApproach.stop()
            session.disconnect()
        },
    })
    const cancelConnection = () => leaveSession('nickname')
    const { inventory, windows, characterApproach } = useGameplayWindows(
        state,
        () => leaveSession('nickname', 'logout'),
        () => Boolean(recovery.state.value)
    )
    const { life, test, session } = useSessionControls(
        state,
        inventory,
        windows,
        entry.joinGame,
        () => leaveSession('hero-class')
    )
    function leaveSession(focusId: string, reason?: 'logout'): void {
        if (focusId === 'hero-class') entry.retireCharacter()
        recovery.cancel()
        entry.pauseEntry()
        session.leaveSession(focusId, reason)
    }

    return {
        ...state,
        ...inventory,
        ...test,
        ...life,
        ...windowControls(windows),
        leaveSession,
        joinGame: entry.joinGame,
        connectionRecovery: recovery.state,
        retryConnection: recovery.retry,
        cancelConnection,
    }
}

function windowControls(windows: ReturnType<typeof useAppWindows>) {
    const { canSelectTarget, isPositionVisible } = windows.dialogueSwitch
    return {
        windows,
        gameMenu: windows.gameMenu,
        automationPanels: windows.automationPanels,
        worldInputBlocked: windows.worldInputBlocked,
        prepareAutomationWindow: windows.prepareAutomationWindow,
        canSelectTarget,
        isPositionVisible,
    }
}

function useSessionControls(
    state: ReturnType<typeof useGameplayState>,
    inventory: ReturnType<typeof useGameplayInventory>,
    windows: ReturnType<typeof useAppWindows>,
    joinGame: () => Promise<void>,
    newLife: () => void
) {
    const { game, localCharacter, heroName } = state
    const life = useLifeChoice({
        character: () => localCharacter.value,
        connected: () => state.status.value === 'Connected',
        send: (command) => game.value?.sendCommand(command),
        newLife,
        defeated: state.defeated,
    })
    const test = useGameTestControls({
        ...state,
        ...inventory,
        setNickname: heroName.setManually,
        joinGame,
    })
    const session = useAppSession({
        ...state,
        ...inventory,
        ...windows,
        testInterface: test.testInterface,
    })
    return { life, test, session }
}

function useGameplayWindows(
    state: ReturnType<typeof useGameplayState>,
    leave: () => void,
    recovering: () => boolean
) {
    const inventory = useGameplayInventory(state, () =>
        Boolean(windows.automationPanels.value?.hasOpenWindow)
    )
    const windows = useAppWindows({
        ...state,
        ...inventory,
        characterId: () => state.localCharacter.value?.id,
        social: state.gameWindows,
        toggleInventory: inventory.toggleInventory,
        recovering,
        leave,
    })
    const characterApproach = useCharacterApproach({
        game: state.game,
        snapshot: state.snapshot,
        player: () => state.localCharacter.value,
        selectedId: () => state.gameplay.value?.selectedId,
        blocked: () => windows.worldInputBlocked.value || inventory.planting.value,
        select: (id) => state.gameplay.value?.select(id) ?? false,
        canOpen: (id) => state.interaction.value?.canOpenFor(`character:${id}`) ?? false,
        open: windows.openNearbyMenu,
    })
    return { inventory, windows, characterApproach }
}

function useGameplayState(isStarted: Ref<boolean>) {
    const game = shallowRef<RatataGame>()
    const snapshot = ref<WorldSnapshot>()
    const localPlayerId = ref<string>()
    const notice = ref('')
    const errorMessage = ref('')
    const archetype = ref<CharacterArchetype>('human')
    const gameplay = ref<InstanceType<typeof GameplayOverlay>>()
    const { nickname, ...heroName } = useHeroName(undefined, () => (errorMessage.value = ''))
    const { localCharacter, visibleCharacters } = useCharacterViews(snapshot, game, localPlayerId)
    provideDarkPanelTheme(() => heroClassTheme(localCharacter.value?.heroClass))
    return {
        game,
        snapshot,
        localPlayerId,
        notice,
        errorMessage,
        nickname,
        heroName,
        localCharacter,
        visibleCharacters,
        isStarted,
        heroClass: ref<HeroClass>('vanguard'),
        archetype,
        setArchetype: (value: CharacterArchetype) => {
            archetype.value = value
            errorMessage.value = ''
        },
        defeated: ref(false),
        isJoining: ref(false),
        status: ref('Ready'),
        graphicsRecovery: ref<GraphicsRecoveryState>(),
        gameHost: ref<HTMLElement>(),
        gameplay,
        selectTarget: (key: string) => gameplay.value?.selectKey(key) ?? false,
        interaction: ref<InstanceType<typeof NearbyInteraction>>(),
        gameWindows: ref<InstanceType<typeof GameWindows>>(),
        notices: createTransientNotices((text) => (notice.value = text)),
        hotbarSession: provideHotbarSession(() => snapshot.value?.serverEpoch),
        ...useAppChat(),
    }
}

function useGameplayInventory(
    state: ReturnType<typeof useGameplayState>,
    automationOpen: () => boolean
) {
    const { game, localCharacter, status, snapshot } = state
    const inventory = useInventoryUi(
        () => game.value,
        () => closeChest()
    )
    const {
        chest,
        close: closeChest,
        pending: chestPending,
    } = useChestSession({
        snapshot,
        player: localCharacter,
        connected: () => status.value === 'Connected',
        send: (command) => game.value?.sendCommand(command),
        onOpen: () => {
            // A late server reply must not replace a newer editor or destroy its draft.
            if (automationOpen()) {
                closeChest()
                return
            }
            inventory.inventoryOpen.value = false
            if (snapshot.value?.adventure?.dialogue)
                game.value?.sendCommand({ type: 'dialogue_choice', choiceId: 'close' })
        },
    })
    return { ...inventory, chest, closeChest, chestPending }
}
