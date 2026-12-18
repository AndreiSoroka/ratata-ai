import {
    CENTER_LOCATION_ID,
    type ItemId,
    NPC_NAMES,
    type Vector2,
} from '@my-game-ratata/contracts'

import { GameCharacter } from './character'
import { EconomyWorkerController } from './economyWorkers'
import { addInventoryItem, createItemInstance, equipDirect } from './inventory'
import { citySpawnPosition } from './mapCityAnchors'
import type { NavigationService } from './navigation'
import { initializeNpcProgression } from './npcProgression'
import type { SpawnedCharacter } from './spawns'
import { registerFieldWorkerEquipment } from './workerEquipment'
import { walkableNear } from './workerNavigation'
import type { FieldSupplierJob } from './workerSupplies'
export type WorkerJob = FieldSupplierJob | 'farmer'
const jobs: Array<{
    job: WorkerJob
    id: string
    name: string
    tool?: ItemId
    tile: Vector2
}> = [
    {
        job: 'lumberjack',
        id: 'npc_lumberjack_1',
        name: NPC_NAMES.npc_lumberjack_1[0],
        tool: 'axe',
        tile: { x: 39, y: 66 },
    },
    {
        job: 'miner',
        id: 'npc_miner_1',
        name: NPC_NAMES.npc_miner_1[0],
        tool: 'pickaxe',
        tile: { x: 43, y: 66 },
    },
    {
        job: 'farmer',
        id: 'npc_farmer_1',
        name: NPC_NAMES.npc_farmer_1[0],
        tile: { x: 35, y: 66 },
    },
]

/** Authored settlement/work roles, independent from current travel or controller. */
export function workerHomeDefinitions() {
    return jobs.map(({ id, job, name }) => ({
        id,
        job,
        name,
        cityId: CENTER_LOCATION_ID,
    }))
}

export function createEconomyWorkers(
    navigation: NavigationService
): SpawnedCharacter[] {
    return jobs.map((definition, index) => {
        const desired = navigation.tileToWorld(definition.tile)
        const character = new GameCharacter({
            id: definition.id,
            nickname: definition.name,
            archetype: 'human',
            controllerKind: 'scripted',
            faction: 'peaceful',
            mortal: true,
            respawnPolicy: 'none',
            locationId: CENTER_LOCATION_ID,
            spawnPosition:
                navigation.grid.cityAnchors === undefined
                    ? walkableNear(navigation, desired)
                    : citySpawnPosition(
                          navigation,
                          'service.workshop',
                          definition.tile,
                          {
                              x: (index - 1) * navigation.grid.tileWidth,
                              y: index === 1 ? navigation.grid.tileHeight : 0,
                          }
                      ),
            visualId:
                definition.job === 'farmer' ? 'female_player' : 'male_player_2',
            soul: {
                personality:
                    'Работает для города, бережёт инструменты и избегает опасности.',
                controlSource: 'script',
                canSpeak: true,
            },
        })
        character.tags.add(`worker.${definition.job}`)
        initializeNpcProgression(character)
        character.tags.add(`worker.city.${CENTER_LOCATION_ID}`)
        equipDirect(character.equipment, createItemInstance('boots'))
        if (definition.tool !== undefined) {
            equipDirect(
                character.equipment,
                createItemInstance(definition.tool)
            )
        }
        if (definition.job !== 'farmer') {
            registerFieldWorkerEquipment(character)
        }
        if (definition.job === 'farmer') {
            addInventoryItem(
                character.inventory,
                createItemInstance('wheat_seed', 10)
            )
        }
        return {
            character,
            controller: new EconomyWorkerController(definition.job),
        }
    })
}
