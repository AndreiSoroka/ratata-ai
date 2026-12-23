import {
    type AuthoredContainerDefinition,
    containerBounds,
    FARM_SUPPLY_CHESTS,
    storageCapacities,
} from '@my-game-ratata/contracts'

import { generateChestSpawns } from '../../../../scripts/generate-dungeon-chests.mjs'
import {
    addInventoryItems,
    createItemInstance,
    type InventoryItemInstance,
} from './inventory'
import type { NavigationService } from './navigation'
import { travelZoneBounds } from './travelZone'
import { initialCartStorage } from './worldCart'
import type { WorldChest } from './worldChest'
import {
    generateChestContents,
    generateFarmSupplyContents,
} from './worldInventoryHelpers'

export function createWorldChests(
    navigation: NavigationService,
    locationId = navigation.grid.id,
    random: () => number = Math.random,
    dungeon = false,
    realNow = Date.now()
): Map<string, WorldChest> {
    const authoredContainers = navigation.grid.containers ?? []
    const farmChests = FARM_SUPPLY_CHESTS.filter(
        (chest) => chest.locationId === locationId
    )
    const occupied = [
        ...authoredContainers.map((container) => container.bounds),
        ...farmChests.map((chest) => containerBounds(chest.position)),
    ]
    const { chests, cartAreas } = initialCartStorage(
        navigation,
        locationId,
        occupied
    )
    occupied.push(...cartAreas)
    const passages = (navigation.grid.dungeonPassages ?? []).map((passage) => ({
        trigger: travelZoneBounds(passage),
        arrival: passage.arrival,
    }))
    const spawns = generateChestSpawns(
        navigation.grid,
        occupied,
        passages,
        navigation.grid.dungeonHazardCells,
        dungeon
    )
    for (const { id, position, rich } of spawns) {
        chests.set(id, {
            contents: generateChestContents(
                rich,
                random,
                dungeon,
                realNow,
                locationId
            ),
            id,
            opened: false,
            position,
        })
    }
    for (const definition of farmChests) {
        chests.set(definition.id, {
            contents: generateFarmSupplyContents(random),
            id: definition.id,
            position: { ...definition.position },
            opened: false,
        })
    }
    addAuthoredChests(chests, authoredContainers, realNow)
    return chests
}

export function addAuthoredChests(
    chests: Map<string, WorldChest>,
    containers: readonly AuthoredContainerDefinition[],
    realNow = Date.now()
): void {
    for (const definition of containers) {
        const { bounds, contents, ...metadata } = definition
        if (chests.has(definition.id)) {
            throw new Error(`Duplicate container: ${definition.id}`)
        }
        const stock: InventoryItemInstance[] = []
        if (
            !addInventoryItems(
                stock,
                contents.map(({ itemId, quantity }) =>
                    createItemInstance(itemId, quantity, realNow)
                ),
                storageCapacities[definition.kind]
            )
        ) {
            throw new Error(`Invalid initial stocks: ${definition.id}`)
        }
        chests.set(definition.id, {
            ...metadata,
            bounds: { ...bounds },
            position: {
                x: bounds.x + bounds.width / 2,
                y: bounds.y + bounds.height / 2,
            },
            contents: stock,
            opened: false,
        })
    }
}
