import type { AdventureResourceNode } from '@my-game-ratata/contracts'

import { AdventureResources } from './adventureResources'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import type { CityWorldState } from './cityWorldState'
import { executeContainerCommand } from './containerCommands'
import type { HarvestDrops } from './harvestWork'
import type { InventoryItemInstance } from './inventory'
import type { NavigationService } from './navigation'
import type { WorldLocations } from './worldLocations'
import type { WorldObjectDefinition } from './worldObjectData'
import { WorldObjects } from './worldObjects'

export interface AdventureServiceOptions {
    farmRandom?: () => number
    waterRandom?: () => number
    ovenRandom?: () => number
    herbRegrowMs?: number
    harvestDrops?: HarvestDrops
    openContainer?: (
        actor: GameCharacter,
        id: string,
        now: number
    ) => AdventureActionResult
    now?: () => number
    realNow?: () => number
    navigationForLocation?: (id: string) => NavigationService
    resourceNodes?: AdventureResourceNode[]
    worldObjects?: WorldObjectDefinition[]
    debugMerchant?: boolean
    debugMasteryStones?: boolean
}

export function createAdventureEnvironment(
    options: AdventureServiceOptions,
    economy: () => CityEconomyService,
    cities?: CityWorldState
): [AdventureResources, WorldObjects] {
    const { harvestDrops, realNow = Date.now } = options
    return [
        new AdventureResources(
            options.resourceNodes,
            (actor, recipeId, instanceId) =>
                economy().recordCraftOutput(actor, recipeId, instanceId),
            harvestDrops === undefined
                ? undefined
                : { ...harvestDrops, realNow },
            options.farmRandom,
            options.herbRegrowMs,
            realNow
        ),
        new WorldObjects(
            options.worldObjects,
            options.openContainer,
            cities,
            options.navigationForLocation,
            options.waterRandom,
            options.debugMasteryStones
        ),
    ]
}

/** One world inventory for human commands, scripted work and agent intentions. */
export function adventureWorldOptions(world: () => WorldLocations) {
    return {
        navigationForLocation: (id: string) => world().get(id).navigation,
        openContainer: (actor: GameCharacter, id: string, now: number) =>
            executeContainerCommand(
                world().get(actor.locationId).inventory.containers,
                actor,
                { type: 'open_chest', chestId: id },
                now
            ),
        harvestDrops: {
            random: Math.random,
            drop: (actor: GameCharacter, item: InventoryItemInstance) =>
                world()
                    .get(actor.locationId)
                    .inventory.dropItemNear(item, actor.position, actor.id),
        },
    }
}
