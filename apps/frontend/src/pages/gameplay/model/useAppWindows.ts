import type { WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, nextTick, provide, type Ref, ref } from 'vue'

import type { CharacterTab } from '@/entities/character-window'

import type { ChatInputState } from '../../../game/runtime/chatInput'
import type { RatataGame } from '../../../game/runtime/ratataGame'
import type AutomationPanels from '../ui/AutomationPanels.vue'
import { gameUiSoundKey } from './gameUiSound'
import { useCharacterWindow } from './useCharacterWindow'
import { useGameMenu } from './useGameMenu'
import { useStationWindow } from './useStationWindow'

interface AppWindowsOptions {
    recovering: () => boolean
    characterId?: () => string | undefined
    game: Ref<RatataGame | undefined>
    isStarted: Ref<boolean>
    chatInput: Ref<ChatInputState>
    planting: Ref<boolean>
    inventoryOpen: Ref<boolean>
    chestPending: Ref<boolean>
    status: Ref<string>
    defeated: Ref<boolean>
    snapshot: Ref<WorldSnapshot | undefined>
    gameplay: Ref<
        { select: (id: string) => boolean | void; selectKey: (key: string) => boolean } | undefined
    >
    interaction: Ref<{ openMenu: (expectedKey?: string, forceMenu?: boolean) => void } | undefined>
    social?: Ref<{ hasOpenWindow: boolean } | undefined>
    closeInventory: () => void
    closeContainers: () => void
    toggleInventory: () => void
    leave: () => void
}

export interface DialogueSwitchContext {
    canSelectTarget: (key: string) => boolean
    isPositionVisible: RatataGame['isInteractionVisible']
    connected: () => boolean
    blocked: () => boolean
    openCharacterMenu: (id: string) => void
}

export function useAppWindows(options: AppWindowsOptions) {
    provide(gameUiSoundKey, (id) => options.game.value?.playUiSound(id))
    const automationPanels = ref<InstanceType<typeof AutomationPanels>>()
    function afterAutomation(next: () => void): void {
        if (automationPanels.value) automationPanels.value.requestClose(next)
        else next()
    }
    const gameMenu = useGameMenu({
        available: () => options.isStarted.value && !options.recovering(),
        game: () => options.game.value,
        chatting: () => options.chatInput.value.active,
        leave: () => afterAutomation(options.leave),
    })
    const character = useCharacterWindow({
        available: () => options.isStarted.value && Boolean(options.snapshot.value),
        identity: () => options.characterId?.(),
        game: () => options.game.value,
        prepare: prepareAutomationWindow,
    })
    const { characterOpen } = character
    const station = useStationWindow(options)
    const localPanelOpen = () =>
        Boolean(automationPanels.value?.hasOpenWindow || station.station.value)
    const worldInputBlockedByWindow = computed(() =>
        blocksDialogueSwitch(options, gameMenu.open.value, characterOpen.value, localPanelOpen())
    )
    const hasDialogue = () => Boolean(options.snapshot.value?.adventure?.dialogue)
    const hasNestor = () => Boolean(options.snapshot.value?.cartography?.nestor)
    const worldInputBlocked = computed(
        () => worldInputBlockedByWindow.value || hasDialogue() || hasNestor()
    )
    const openNearbyMenu = (id?: string, forceMenu = false) =>
        afterAutomation(() => showNearbyMenu(options, characterOpen, id, forceMenu))
    const inventory = inventoryActions(options, gameMenu, afterAutomation, () => {
        station.closeStation()
        characterOpen.value = false
    })
    function prepareAutomationWindow(): void {
        station.closeStation()
        characterOpen.value = false
        options.closeContainers()
        if (hasNestor()) options.game.value?.sendCommand({ type: 'cartography', action: 'close' })
        if (hasDialogue())
            options.game.value?.sendCommand({ type: 'dialogue_choice', choiceId: 'close' })
    }
    function openCharacter(): void {
        if (gameMenu.open.value) {
            if (characterOpen.value) gameMenu.resume()
            else gameMenu.dismiss()
        }
        afterAutomation(character.openCharacter)
    }
    function openAutomation(window: 'markers' | 'scenarios'): void {
        gameMenu.resume()
        automationPanels.value?.open(window)
    }
    return {
        automationPanels,
        gameMenu,
        ...character,
        openCharacter,
        openMap: () => openCharacterTab(character, 'map', afterAutomation),
        toggleCharacter: () => (characterOpen.value ? character.closeCharacter() : openCharacter()),
        worldInputBlocked,
        ...station,
        openStation: (...args: Parameters<typeof station.openStation>) =>
            afterAutomation(() => station.openStation(...args)),
        dialogueSwitch: createDialogueSwitchContext(
            options,
            worldInputBlockedByWindow,
            openNearbyMenu
        ),
        openNearbyMenu,
        openCartographyPoint: cartographyPointOpener(options, worldInputBlocked),
        ...inventory,
        prepareAutomationWindow,
        openAutomation,
    }
}

function cartographyPointOpener(options: AppWindowsOptions, worldInputBlocked: Ref<boolean>) {
    return (key: string) => {
        if (
            worldInputBlocked.value ||
            options.planting.value ||
            options.chestPending.value ||
            options.snapshot.value?.professionAction?.kind === 'cartography' ||
            options.gameplay.value?.selectKey(key) !== true
        )
            return
        void nextTick(() => options.interaction.value?.openMenu(key))
    }
}

function openCharacterTab(
    character: ReturnType<typeof useCharacterWindow>,
    tab: CharacterTab,
    afterAutomation: (next: () => void) => void
): void {
    if (character.characterOpen.value) character.setCharacterTab(tab)
    else
        afterAutomation(() => {
            character.setCharacterTab(tab)
            character.openCharacter()
        })
}

function blocksDialogueSwitch(
    options: AppWindowsOptions,
    menuOpen: boolean,
    characterOpen: boolean,
    automationOpen?: boolean
): boolean {
    return [
        menuOpen,
        characterOpen,
        options.inventoryOpen.value,
        options.chestPending.value,
        options.chatInput.value.active,
        options.status.value !== 'Connected',
        options.defeated.value,
        options.social?.value?.hasOpenWindow,
        automationOpen,
    ].some(Boolean)
}

function createDialogueSwitchContext(
    options: AppWindowsOptions,
    blockedByWindow: Readonly<Ref<boolean>>,
    openNearbyMenu: (id: string, forceMenu: boolean) => void
): DialogueSwitchContext {
    return {
        canSelectTarget: (key) => options.game.value?.canSelectTarget(key) ?? false,
        isPositionVisible: (position, bounds, range) =>
            options.game.value?.isInteractionVisible(position, bounds, range) ?? false,
        connected: () => options.status.value === 'Connected',
        blocked: () => blockedByWindow.value || options.planting.value,
        openCharacterMenu: (id) => openNearbyMenu(id, true),
    }
}

function showNearbyMenu(
    options: AppWindowsOptions,
    characterOpen: Ref<boolean>,
    id: string | undefined,
    forceMenu: boolean
): void {
    if (options.planting.value || options.chestPending.value) return
    if (id && options.gameplay.value?.select(id) === false) return
    characterOpen.value = false
    options.closeInventory()
    void nextTick(() =>
        options.interaction.value?.openMenu(id ? `character:${id}` : undefined, forceMenu)
    )
}

function inventoryActions(
    options: AppWindowsOptions,
    gameMenu: ReturnType<typeof useGameMenu>,
    afterAutomation: (next: () => void) => void,
    prepare: () => void
) {
    function toggleInventory(): void {
        afterAutomation(() => {
            prepare()
            options.toggleInventory()
        })
    }
    function openInventory(): void {
        if (options.inventoryOpen.value) gameMenu.resume()
        else {
            gameMenu.dismiss()
            toggleInventory()
        }
    }
    return { openInventory, toggleInventory }
}
