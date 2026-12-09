import type { WorldObjectSnapshot, WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, nextTick, type Ref, ref, watch } from 'vue'

import type { RatataGame } from '../../../game/runtime/ratataGame'
import { focusWorldInput } from '../../../game/ui/keyboardOwnership'

type StationKind = 'furnace' | 'oven'

interface StationWindowOptions {
    snapshot: Ref<WorldSnapshot | undefined>
    status: Ref<string>
    game: Ref<RatataGame | undefined>
    characterId?: () => string | undefined
    closeContainers: () => void
}

export function useStationWindow(options: StationWindowOptions, closeAutomation: () => void) {
    const selected = ref<{ id: string; kind: StationKind }>()
    const station = computed(() => {
        const snapshot = options.snapshot.value
        const target = selected.value
        if (!target || !snapshot || options.status.value !== 'Connected') return
        const player = snapshot.characters.find(({ id }) => id === options.characterId?.())
        if (!player?.alive) return
        const object = snapshot.adventure?.worldObjects?.find((object) => canOpen(object, target))
        if (object && options.game.value?.isInteractionVisible(object.position, object.bounds)) {
            return object
        }
    })
    watch(station, (object) => {
        if (object === undefined) closeStation()
    })
    function closeStation(): void {
        if (!selected.value) return
        selected.value = undefined
        void nextTick(() => focusWorldInput())
    }
    function openStation(id: string, kind: StationKind): void {
        selected.value = { id, kind }
        if (station.value === undefined) {
            closeStation()
            return
        }
        options.game.value?.releaseUiControls()
        options.closeContainers()
        closeAutomation()
    }
    return { station, openStation, closeStation }
}

function canOpen(object: WorldObjectSnapshot, target: { id: string; kind: StationKind }): boolean {
    const status = object[target.kind]?.status
    return (
        object.id === target.id &&
        object.kind === target.kind &&
        status !== undefined &&
        status !== 'working'
    )
}
