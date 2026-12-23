import {
    CENTER_LOCATION_ID,
    type Vector2,
    type WorldLocation,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { DungeonPassage } from './dungeonMapData'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { npcModelRole } from './npcRoster'
import { isOpenDungeonHole } from './pathfinding'
import {
    canSpringSlimeTakeStair,
    recordSpringSlimeStairArrival,
} from './pursuitDungeon'
import { returnFromPursuit } from './pursuitState'
import { pursuitPortalHomecoming, recordPursuitEntry } from './pursuitTravel'
import type { LocationState } from './worldLocationState'
import { canUsePassage, dungeonPassageDestination } from './worldPassages'

export function dungeonStairLanding(
    actor: GameCharacter,
    passage: DungeonPassage,
    source: LocationState,
    destination: LocationState,
    now: number,
    canTravel: () => boolean
): Vector2 | undefined {
    const counterpart = dungeonPassageDestination(
        passage,
        actor.locationId,
        destination.navigation
    )
    if (
        counterpart === undefined ||
        actor.cart !== undefined ||
        !canUsePassage(actor, now) ||
        npcModelRole(actor.id) === 'city_coordinator' ||
        forbiddenCityEntry(actor, destination) ||
        destination.navigation.isSolidTile(
            destination.navigation.worldToTile(counterpart.arrival)
        ) ||
        !(actor.dungeonSpringHome === undefined
            ? canTravel()
            : canSpringSlimeTakeStair(
                  actor,
                  passage,
                  source.description,
                  destination.description,
                  now
              ))
    ) {
        return undefined
    }
    return counterpart.arrival
}

export type ObserveStairCrossing = (
    passage: DungeonPassage,
    point: Vector2,
    destination: WorldLocation
) => void

export function recordDungeonStairArrival(
    actor: GameCharacter,
    now: number
): void {
    if (actor.dungeonSpringHome === undefined) {
        recordPursuitEntry(actor, now)
    } else {
        recordSpringSlimeStairArrival(actor)
    }
}

export function canEnterPortal(
    actor: GameCharacter,
    next: LocationState,
    now: number
): boolean {
    if (actor.archetype === 'wolf' && forbiddenCityEntry(actor, next)) {
        returnFromPursuit(actor)
        return false
    }
    return (
        actor.archetype !== 'hare' &&
        actor.dungeonSpringHome === undefined &&
        (npcModelRole(actor.id) !== 'city_coordinator' ||
            next.description.id === CENTER_LOCATION_ID) &&
        canUsePassage(actor, now)
    )
}

export function forbiddenCityEntry(
    character: GameCharacter,
    next: LocationState
): boolean {
    return (
        next.description.biome === 'city' &&
        character.faction === 'monsters' &&
        !pursuitPortalHomecoming(character, next.description.id)
    )
}

/** An out-of-range fall can hurt but must leave the slime outside the open hole. */
export function dungeonFallLedge(
    position: Vector2,
    hole: Vector2,
    navigation: NavigationService
): Vector2 | undefined {
    const tile = navigation.worldToTile(hole)
    const current = navigation.worldToTile(position)
    return current.x === tile.x && current.y === tile.y
        ? navigation
              .walkableNeighbors(tile)
              .filter(
                  (neighbor) => !isOpenDungeonHole(navigation.grid, neighbor)
              )
              .map((neighbor) => navigation.tileToWorld(neighbor))
              .sort((a, b) => distance(a, position) - distance(b, position))[0]
        : undefined
}
