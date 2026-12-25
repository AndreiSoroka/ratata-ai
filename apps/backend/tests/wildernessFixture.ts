import type { NavigationService } from '../src/game/navigation'

/** Synthetic outdoor maps need the same indication of a descent as generated ones. */
export function withDungeonEntrance(navigation: NavigationService) {
    const position = navigation.tileToWorld({ x: 2, y: 2 })
    navigation.grid.dungeonPassages = [
        {
            id: 'fixture:down',
            direction: 'down',
            destinationLocationId: 'fixture-dungeon',
            destinationPassageId: 'fixture:up',
            position,
            arrival: position,
            triggerRadius: 4,
        },
    ]
    return navigation
}
