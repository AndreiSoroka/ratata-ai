import type {
    AdventureClientMessage,
    CancelEquipmentClientMessage,
    EquipmentActionClientMessage,
    InventoryActionClientMessage,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import type { NavigationService } from './navigation'
import type { SimulationContext } from './roomSimulation'
import type { WorldLocations } from './worldLocations'

export function advanceRoomEconomy({
    characters,
    room,
    now,
    onEvents,
    world,
}: SimulationContext): void {
    const adventure = room.adventureForWorkers()
    adventure.update(
        now,
        (id) => world.get(id).navigation,
        characters.values(),
        (id) => resourceOccupants(world, id)
    )
    const meals = adventure.economy.feedResidents(characters.values(), now)
    if (meals.length > 0) {
        onEvents(meals)
    }
}

export function createAdventureRequester(
    service: () => AdventureService,
    characters: () => GameCharacter[],
    navigation: (actor: GameCharacter) => NavigationService,
    clock = Date.now
) {
    return (
        actor: GameCharacter,
        message: AdventureClientMessage,
        now = clock()
    ) =>
        service().handleResult(
            actor,
            message,
            characters(),
            navigation(actor),
            now
        )
}
export function createInventoryRequester(world: () => WorldLocations) {
    return (
        actor: GameCharacter,
        message:
            | InventoryActionClientMessage
            | EquipmentActionClientMessage
            | CancelEquipmentClientMessage,
        now: number
    ) =>
        world()
            .get(actor.locationId)
            .inventory.handleInventoryAction(actor, message, now)
}
export function resourceOccupants(world: WorldLocations, locationId: string) {
    const inventory = world.get(locationId).inventory
    return [...inventory.snapshotChests(), ...inventory.snapshotItems()].map(
        ({ position }) => ({
            x: position.x - 8,
            y: position.y - 8,
            width: 16,
            height: 16,
        })
    )
}
