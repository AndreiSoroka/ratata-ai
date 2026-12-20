import type {
    CartographyCommand,
    CharacterSnapshot,
    Vector2,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { cartographyName, tGame } from '@/shared/lib/i18n'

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

function cartographySurveyRange(snapshot: WorldSnapshot) {
    return (snapshot.location?.map.tileWidth ?? 16) * 2
}

function hasCartographyPaper(player: CharacterSnapshot) {
    return player.inventory.some(({ itemId }) => itemId === 'map_paper')
}

export const cartographyFlag = { width: 20, height: 24, offset: 7 }

export function cartographyFlagBounds({ x, y }: Vector2) {
    const { width, height, offset } = cartographyFlag
    return { x: x - width / 2, y: y - offset - height, width, height }
}

export function availableCartographySurveys(snapshot: WorldSnapshot, player: CharacterSnapshot) {
    const view = snapshot.cartography
    if (!view?.learned || !player.alive || player.tags.includes('offline')) return []
    const sheets = cartographyFieldMaps(snapshot)
    if (sheets.length === 0 || hasCartographyPaper(player)) return view.surveys
    return view.surveys.filter(({ recordedOn }) =>
        sheets.some(({ instanceId }) => !recordedOn?.includes(instanceId))
    )
}

export function nearbyCartographyTargets(snapshot: WorldSnapshot, player: CharacterSnapshot) {
    if (snapshot.professionAction?.kind === 'cartography') return []
    const range = cartographySurveyRange(snapshot)
    const sheets = cartographyFieldMaps(snapshot)
    const hasPaper = hasCartographyPaper(player)
    const action = snapshot.location?.biome === 'dungeon' ? 'sketch' : 'survey'
    const actionLabel = tGame(
        action === 'sketch' ? 'game.cartography.sketch' : 'game.cartography.survey'
    )
    return availableCartographySurveys(snapshot, player)
        .filter((point) => interactionDistance(player, point) <= range)
        .map((point) => {
            const options = sheets
                .filter(({ instanceId }) => !point.recordedOn?.includes(instanceId))
                .map((sheet) => ({
                    id: `cartography-sheet:${sheet.instanceId}`,
                    label: `${cartographyName(sheet)} · ${sheet.coverage} · ${sheet.author}`,
                    mapId: sheet.instanceId,
                }))
            const choices =
                hasPaper || options.length === 0
                    ? [
                          ...options,
                          {
                              id: 'cartography-new-sheet',
                              label: tGame('game.cartography.newSheet'),
                              mapId: undefined,
                          },
                      ]
                    : options
            const labels = new Map<string, number>()
            for (const { label } of choices) labels.set(label, (labels.get(label) ?? 0) + 1)
            return {
                key: `survey:${point.id}`,
                name: tGame('game.cartography.vantage'),
                position: point.position,
                range,
                actions: choices.map(({ id, label, mapId }, index) => ({
                    id,
                    label: choices.length === 1 ? actionLabel : choiceLabel(label, labels, index),
                    command: {
                        type: 'cartography',
                        action,
                        pointId: point.id,
                        ...(mapId && { mapId }),
                    } satisfies CartographyCommand,
                })),
            }
        })
}

function choiceLabel(label: string, labels: ReadonlyMap<string, number>, index: number) {
    return (labels.get(label) ?? 0) > 1 ? `${label} · ${index + 1}` : label
}
