import { formatAuthoredText, type GameLocale } from '@my-game-ratata/contracts'

import type { MapBuildingDefinition } from './mapBuildings'

export function buildingName(
    building: MapBuildingDefinition,
    locale: GameLocale
): string {
    return building.nameMessage === undefined
        ? building.name
        : formatAuthoredText(building.nameMessage, locale, building.name)
}
