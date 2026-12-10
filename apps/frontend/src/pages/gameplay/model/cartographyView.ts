import type {
    CartographyMapSnapshot,
    CharacterSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { onBeforeUnmount, onMounted } from 'vue'

import { cartographySurveyRange } from '@/game/ui/cartographyActions'
import { interactionDistance } from '@/game/ui/interactionTargets'
import { gameKeyBlocked } from '@/game/ui/keyboardOwnership'

export type CartographyView = NonNullable<WorldSnapshot['cartography']>

export type AtlasPersonalMarker = NonNullable<CartographyView['personalMarkers']>[number]

export function detailedMapMarkers(
    view: CartographyView,
    area?: CartographyMapSnapshot['areas'][number],
    floor?: CartographyMapSnapshot['floors'][number]
): AtlasPersonalMarker[] {
    const id = area?.id ?? floor?.id
    const drawing = area?.drawing ?? floor
    if (!view.learned || !drawing) return []
    const corridors = floor ? new Set(floor.corridors) : undefined
    return (view.personalMarkers ?? []).filter(
        ({ locationId, position: { x, y } }) =>
            locationId === id &&
            x >= 0 &&
            x < drawing.width &&
            y >= 0 &&
            y < drawing.height &&
            (!floor ||
                corridors?.has(Math.floor(y) * floor.width + Math.floor(x)) ||
                floor.rooms.some(
                    ({ bounds }) =>
                        x >= bounds.x &&
                        x < bounds.x + bounds.width &&
                        y >= bounds.y &&
                        y < bounds.y + bounds.height
                ))
    )
}

export function positionForMap(view: CartographyView | undefined, locationId?: string) {
    return view?.learned && view.pose && view.pose.locationId === locationId
        ? view.pose.position
        : undefined
}

export function mapForLocation(view: CartographyView | undefined, locationId?: string) {
    return view?.maps.find(
        (map) => areaForLocation(map, locationId) || floorForLocation(map, locationId)
    )
}

export function areaForLocation(map: CartographyMapSnapshot | undefined, locationId?: string) {
    return map?.areas.find(({ id }) => id === locationId)
}

export function floorForLocation(map: CartographyMapSnapshot | undefined, locationId?: string) {
    return map?.floors.find(({ id }) => id === locationId)
}

export function hasPaper(player: CharacterSnapshot) {
    return player.inventory.some(({ itemId }) => itemId === 'map_paper')
}

export function surveyInRange(
    snapshot: WorldSnapshot | undefined,
    player: CharacterSnapshot,
    mapId?: string
) {
    if (!snapshot) return
    const range = cartographySurveyRange(snapshot)
    return [...(snapshot.cartography?.surveys ?? [])]
        .filter((point) => !mapId || !point.recordedOn?.includes(mapId))
        .sort((a, b) => interactionDistance(player, a) - interactionDistance(player, b))
        .find((point) => interactionDistance(player, point) <= range)
}

export function useCartographyShortcut(open: () => void, available: () => boolean): void {
    function key(event: KeyboardEvent): void {
        if (event.code !== 'KeyM' || !available() || gameKeyBlocked(event)) return
        event.preventDefault()
        if (!event.repeat) open()
    }
    onMounted(() => window.addEventListener('keydown', key, true))
    onBeforeUnmount(() => window.removeEventListener('keydown', key, true))
}
