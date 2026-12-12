import {
    facesWallFixture,
    interactionApproachPoints,
    type Vector2,
    wallFixtureApproach,
    WORLD_OBJECT_INTERACTION_RANGE,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { visibleBuildingPoint } from './mapBuildings'
import { distance } from './math'
import type { NavigationService } from './navigation'
import type { WorldObjectDefinition } from './worldObjectData'

export function canInteractWithWorldObject(
    actor: GameCharacter,
    object: WorldObjectDefinition | undefined,
    navigation: NavigationService | undefined,
    now: number
): object is WorldObjectDefinition {
    if (
        object === undefined ||
        navigation === undefined ||
        !actor.alive ||
        actor.tags.has('offline') ||
        actor.tags.has('state.retired') ||
        actor.stunUntil > now ||
        actor.isActionLocked(now)
    ) {
        return false
    }
    return withinWorldObjectReach(actor.position, object, navigation)
}

export function withinWorldObjectReach(
    position: Vector2,
    object: WorldObjectDefinition,
    navigation: NavigationService
): boolean {
    if (isWallFixture(object)) {
        const approach = wallFixtureApproach(object.bounds)
        return (
            facesWallFixture(approach, position) &&
            distance(position, approach) <= WORLD_OBJECT_INTERACTION_RANGE &&
            navigation.hasLineOfSight(position, approach)
        )
    }
    const approaches = interactionApproachPoints(
        position,
        object.interactionAreas ?? [object.bounds]
    )
    return approaches.some(
        (point) =>
            distance(position, point) <= WORLD_OBJECT_INTERACTION_RANGE &&
            navigation.hasLineOfSight(position, point)
    )
}

export function isWallFixture(object: WorldObjectDefinition): boolean {
    return object.kind === 'wall_torch' || object.waterSource === 'spring'
}

export function workstationReachable(
    actor: GameCharacter,
    object: WorldObjectDefinition,
    navigation: NavigationService | undefined,
    now: number
): boolean {
    const { x, y, width, height } = object.bounds
    return (
        actor.locationId === object.locationId &&
        navigation !== undefined &&
        visibleBuildingPoint(navigation.grid.buildings ?? [], actor.position, {
            x: x + width / 2,
            y: y + height / 2,
        }) &&
        canInteractWithWorldObject(actor, object, navigation, now)
    )
}
