import type { CharacterArchetype, HeroClass, WorldSnapshot } from '@my-game-ratata/contracts'
import { type Ref, ref } from 'vue'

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
    const { game, localCharacter, heroName, heroClass, archetype } = state
    const { joinGame, pauseEntry, retireCharacter } = useCharacterEntry({
        heroName,
        canEnterWorld,
        selectedCharacter: () => ({ archetype: archetype.value, heroClass: heroClass.value }),
        debugCharacterSelection,
        started: () => isStarted.value,
        activate: (entry) =>
            startAppRuntime({
                ...state,
                ...entry,
                onJoinAccepted: (player) => {
                    archetype.value = player.archetype
                    entry.onJoinAccepted()
                },
                container: () => state.gameHost.value,
                gameplay: () => state.gameplay.value,
                characterApproach,
                confirmDeath: () => {
                    retireLocalCharacter()
                    life.confirmDeath()
                },
                cleanupFailedJoin,
                ...windows,
            }),
    })
    const { inventory, windows, characterApproach } = useGameplayWindows(state, () =>
        leaveSession('nickname')
    )
    const life = useLifeChoice({
        character: () => localCharacter.value,
        connected: () => state.status.value === 'Connected',
        send: (command) => game.value?.sendCommand(command),
        newLife: () => leaveSession('hero-class'),
        defeated: state.defeated,
    })
    const test = useGameTestControls({
        ...state,
        ...inventory,
        setNickname: heroName.setManually,
        joinGame,
    })
    const { leaveSession: exitSession, cleanupFailedJoin } = useAppSession({
        ...state,
        ...inventory,
        ...windows,
        testInterface: test.testInterface,
    })
    function retireLocalCharacter(): void {
        const nickname = localCharacter.value?.nickname
        if (nickname !== undefined) retireCharacter(nickname)
    }

    function leaveSession(focusId: string): void {
        if (focusId === 'hero-class') retireLocalCharacter()
        pauseEntry()
        exitSession(focusId)
    }

    const { canSelectTarget, isPositionVisible } = windows.dialogueSwitch
    return {
        ...state,
        ...inventory,
        ...test,
        ...life,
        windows,
        gameMenu: windows.gameMenu,
        automationPanels: windows.automationPanels,
        worldInputBlocked: windows.worldInputBlocked,
        prepareAutomationWindow: windows.prepareAutomationWindow,
        canSelectTarget,
        isPositionVisible,
        leaveSession,
        joinGame,
    }
}

function useGameplayWindows(state: ReturnType<typeof useGameplayState>, leave: () => void) {
    const inventory = useGameplayInventory(state, () =>
        Boolean(windows.automationPanels.value?.hasOpenWindow)
    )
    const windows = useAppWindows({
        ...state,
        ...inventory,
        characterId: () => state.localCharacter.value?.id,
        social: state.gameWindows,
        toggleInventory: inventory.toggleInventory,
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
    const game = ref<RatataGame>()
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
        ...useAppChat(snapshot, localPlayerId),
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
