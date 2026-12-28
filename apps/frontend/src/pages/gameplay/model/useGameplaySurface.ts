import type { ClientMessage } from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { provideItemFreshnessClock } from '@/entities/items'
import { focusWorldInput } from '@/game/ui/keyboardOwnership'

import { useCartographyShortcut } from './cartographyView'
import { provideChestOpeningKey } from './chestOpeningKey'
import type { useGameplaySession } from './useGameplaySession'

export function useGameplaySurface(session: ReturnType<typeof useGameplaySession>) {
    const { connectionRecovery, gameMenu, gameWindows, isStarted, snapshot, status, windows } =
        session
    const nearbyTargetKey = ref<string>()
    provideItemFreshnessClock(() => snapshot.value?.realTime)
    const openingKey = provideChestOpeningKey()
    watch(
        [
            status,
            () => session.localCharacter.value?.id,
            () => session.localCharacter.value?.alive,
            () => snapshot.value?.location?.id,
        ],
        openingKey.cancel
    )
    const surfaceInert = computed(() =>
        Boolean(connectionRecovery.value || gameMenu.open.value || windows.characterOpen.value)
    )

    // The connection dialog closes on world_init. The new canvas may arrive later.
    let restoreWorldFocus = false
    watch(
        [connectionRecovery, status, isStarted],
        ([recovery, currentStatus, started]) => {
            if (recovery || !started) {
                nearbyTargetKey.value = undefined
                restoreWorldFocus = Boolean(recovery)
            } else if (restoreWorldFocus && currentStatus === 'Map loading failed') {
                if (document.activeElement === document.body)
                    document.querySelector<HTMLButtonElement>('.game-error button')?.focus()
            } else if (restoreWorldFocus && currentStatus === 'Connected') {
                restoreWorldFocus = false
                if (document.activeElement === document.body) focusWorldInput()
            }
        },
        { flush: 'post' }
    )
    useCartographyShortcut(windows.openMap, () =>
        Boolean(
            session.localCharacter.value?.alive &&
            !windows.characterOpen.value &&
            !session.worldInputBlocked.value
        )
    )

    function interact(command: ClientMessage): void {
        if (command.type === 'open_chest') openingKey.request(command.chestId)
        if (command.type === 'world_interact') {
            const object = snapshot.value?.adventure?.worldObjects?.find(
                ({ id }) => id === command.objectId
            )
            if (object?.kind === 'furnace' || object?.kind === 'oven') {
                windows.openStation(object.id, object.kind)
                return
            }
        }
        gameWindows.value?.command(command)
    }

    const touch = useCoarsePointer()
    const touchControls = computed(
        () =>
            touch.value &&
            !surfaceInert.value &&
            !session.graphicsRecovery.value &&
            !session.planting.value &&
            !session.interaction.value?.menuOpen
    )
    function beginChat() {
        if (
            touchControls.value &&
            !session.worldInputBlocked.value &&
            session.localCharacter.value?.alive
        )
            session.game.value?.beginChat()
    }
    return { nearbyTargetKey, surfaceInert, interact, touchControls, beginChat }
}

function useCoarsePointer() {
    const coarse = window.matchMedia?.('(pointer: coarse)')
    const touch = ref(coarse?.matches ?? false)
    const updatePointer = () => {
        touch.value = coarse.matches
    }
    coarse?.addEventListener('change', updatePointer)
    onBeforeUnmount(() => coarse?.removeEventListener('change', updatePointer))
    return touch
}
