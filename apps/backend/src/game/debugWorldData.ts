import {
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    getWorldLocationDefinition,
    HERB_KINDS,
    legacyContainerTitle,
    type WorldLocationDefinition,
    worldMapLabelKey,
    worldMapLabels,
} from '@my-game-ratata/contracts'

import { createItemInstance } from './inventory'
import type { NavigationService } from './navigation'
import type { WorldChest } from './worldChest'
import { addAuthoredChests } from './worldChestPlacement'

export const debugRegionName = worldMapLabels['debugOrientation.name'][0]

export function debugSurfaceDefinition(): WorldLocationDefinition {
    const city = getWorldLocationDefinition(CENTER_LOCATION_ID)
    if (city === undefined) {
        throw new Error('The debug surface requires a city location')
    }
    return {
        ...city,
        name: debugRegionName,
        nameMessage: { key: worldMapLabelKey('debugOrientation.name') },
        column: 0,
        row: 0,
    }
}

export function debugHerbNodes(
    navigation: NavigationService
): AdventureResourceNode[] {
    const rows = [10, 13, 16, 19]
    return rows.flatMap((y) =>
        HERB_KINDS.flatMap((herbKind, index) =>
            [15 + index, 19 + index].map((x) => ({
                id: `debug:herb:${String(x)}:${String(y)}`,
                kind: 'herbs' as const,
                herbKind,
                locationId: CENTER_LOCATION_ID,
                position: navigation.tileToWorld({ x, y }),
                phase: 'ready' as const,
                remaining: 1,
            }))
        )
    )
}

export function debugChests(
    navigation: NavigationService,
    realNow = Date.now()
): Map<string, WorldChest> {
    const refuge = navigation.grid.encounters?.ashRefuge
    const chests = new Map<string, WorldChest>()
    if (refuge !== undefined) {
        const label = { kind: 'savvaChest' } as const
        chests.set(refuge.chestId, {
            id: refuge.chestId,
            kind: 'chest',
            title: legacyContainerTitle(label),
            label,
            position: { ...refuge.chest },
            contents: [
                createItemInstance('simple_sword'),
                createItemInstance('food', 1, realNow),
                createItemInstance('torch'),
            ],
            opened: false,
        })
    }
    const testChest = navigation.grid.cityAnchors?.['debug.storage.chest']
    if (testChest !== undefined) {
        const id = 'debug:storage:chest'
        chests.set(id, {
            id,
            kind: 'chest',
            position: { ...testChest },
            contents: (['simple_sword', 'food', 'stone'] as const).map(
                (itemId) => createItemInstance(itemId, 1, realNow)
            ),
            opened: false,
        })
    }
    addAuthoredChests(chests, navigation.grid.containers ?? [], realNow)
    return chests
}
