import type {
    CartographyCommand,
    CharacterSnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { tGame } from '@/shared/lib/i18n'

import { interactionDistance } from './interactionTargets'

export function cartographyFieldMaps(snapshot: WorldSnapshot) {
    const location = snapshot.location
    if (!location) return []
    return (snapshot.cartography?.maps ?? []).filter((map) =>
        location.biome === 'dungeon'
            ? map.kind === 'dungeon' && map.key === location.dungeonId
            : map.kind === 'surface'
    )
}

export function canWriteCartography(snapshot: WorldSnapshot, player: CharacterSnapshot) {
    return (
        player.alive &&
        snapshot.cartography?.learned &&
        (cartographyFieldMaps(snapshot).length > 0 ||
            player.inventory.some(({ itemId }) => itemId === 'map_paper'))
    )
}

export function cartographySurveyRange(snapshot: WorldSnapshot) {
    return (snapshot.location?.map.tileWidth ?? 16) * 2
}

export function sketchCartographyCommand(
    snapshot: WorldSnapshot,
    player: CharacterSnapshot
): CartographyCommand | undefined {
    if (!snapshot.cartography?.canSketchRoom || !canWriteCartography(snapshot, player)) return
    const mapId = cartographyFieldMaps(snapshot)[0]?.instanceId
    if (mapId && snapshot.cartography.sketchedOn?.includes(mapId)) return
    return { type: 'cartography', action: 'sketch', ...(mapId && { mapId }) }
}

export function availableCartographySurveys(snapshot: WorldSnapshot) {
    const view = snapshot.cartography
    if (!view?.learned) return []
    const sheet = cartographyFieldMaps(snapshot)[0]
    if (!sheet) return view.surveys
    if (sheet.areas.some(({ id }) => id === snapshot.location?.id)) return []
    return view.surveys.filter(({ recordedOn }) => !recordedOn?.includes(sheet.instanceId))
}

export function nearbyCartographyTargets(snapshot: WorldSnapshot, player: CharacterSnapshot) {
    if (!canWriteCartography(snapshot, player)) return []
    const range = cartographySurveyRange(snapshot)
    const mapId = cartographyFieldMaps(snapshot)[0]?.instanceId
    return availableCartographySurveys(snapshot)
        .filter((point) => interactionDistance(player, point) <= range)
        .map((point) => ({
            key: `survey:${point.id}`,
            name: tGame('game.cartography.vantage'),
            position: point.position,
            range,
            actions: [
                {
                    id: 'cartography-survey',
                    label: tGame('game.cartography.survey'),
                    command: {
                        type: 'cartography',
                        action: 'survey',
                        pointId: point.id,
                        ...(mapId && { mapId }),
                    } satisfies CartographyCommand,
                },
            ],
        }))
}
