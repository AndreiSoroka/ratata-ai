import { DEBUG_COMBAT_CAVE_ID, type Vector2 } from '@my-game-ratata/contracts'

import { canTowThroughTile, cartFits } from './cartMovement'
import type { GameCharacter } from './character'
import type { NavigationService, TileCoordinate } from './navigation'

const constructionPaths = new WeakSet<Vector2[]>()
export function setConstructionPath(actor: GameCharacter, path: Vector2[]) {
    constructionPaths.add(path)
    actor.setPath(path)
}
const echoReturnPaths = new WeakSet<Vector2[]>()

export function canAutoOpenDoors(actor: GameCharacter): boolean {
    return (
        actor.cart === undefined &&
        (constructionPaths.has(actor.path) ||
            scriptedDoorControl(actor) ||
            (echoDoorControl(actor) && echoReturnPaths.has(actor.path)))
    )
}

function scriptedDoorControl(actor: GameCharacter): boolean {
    return (
        actor.soul.controlSource === 'script' &&
        ((actor.controllerKind === 'scripted' &&
            actor.creatureType === 'humanoid') ||
            (actor.controllerKind === 'mob1' &&
                actor.archetype === 'skeleton' &&
                actor.spawnLocationId !== DEBUG_COMBAT_CAVE_ID))
    )
}

function echoDoorControl(actor: GameCharacter): boolean {
    return (
        actor.controllerKind === 'network_player' &&
        !actor.connected &&
        actor.soul.controlSource === 'script'
    )
}

export function findActorPath(
    navigation: NavigationService,
    actor: GameCharacter,
    target: Vector2,
    from = actor.position,
    canVisit?: (tile: TileCoordinate) => boolean
): Vector2[] {
    if (actor.cart !== undefined) {
        return findTowPath(navigation, from, target, canVisit)
    }
    return navigation.findPathWorld(
        from,
        target,
        scriptedDoorControl(actor),
        canVisit
    )
}

export function findTowPath(
    navigation: NavigationService,
    from: Vector2,
    target: Vector2,
    canVisit?: (tile: TileCoordinate) => boolean
): Vector2[] {
    const destination = navigation.clampWorld(target)
    if (
        !cartFits(navigation, destination, 'right') &&
        !cartFits(navigation, destination, 'down')
    ) {
        return []
    }
    return navigation.findPathWorld(
        from,
        destination,
        false,
        (tile) =>
            canTowThroughTile(navigation, tile) && canVisit?.(tile) !== false
    )
}

/** Door permission is attached to the chosen return path and drops when it is replaced. */
export function pathForEchoReturn(
    navigation: NavigationService,
    actor: GameCharacter,
    target: Vector2,
    canVisit?: (tile: TileCoordinate) => boolean
): Vector2[] {
    const path = navigation.findPathWorld(
        actor.position,
        target,
        echoDoorControl(actor),
        canVisit
    )
    echoReturnPaths.add(path)
    return path
}
