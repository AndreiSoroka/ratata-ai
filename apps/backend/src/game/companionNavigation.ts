import {
    type GameEventPayload,
    PORTAL_INTERACTION_TILES,
    type PortalEndpointSnapshot,
    type Vector2,
    WORLD_DIRECTIONS,
} from '@my-game-ratata/contracts'

import type { CompanionWorld } from './agentDecisions'
import type { GameCharacter } from './character'
import { withinPortalReach } from './cityPortals'
import type { CompanionRuntime } from './companionMovement'
import { canAutoOpenDoors, findActorPath } from './doorNavigation'
import type { DungeonPassage } from './dungeonMapData'
import { distance } from './math'
import type { NavigationService, TileCoordinate } from './navigation'
import {
    type RegionalExit,
    regionalExit,
    regionalRoute,
} from './regionalNavigation'
import { nearbyDestinations } from './routeDestination'
import {
    canUsePassage,
    dungeonPassageApproach,
    dungeonPassageTo,
    outsideUnchosenPassages,
} from './worldPassages'

type GroundExit = RegionalExit | { passage: DungeonPassage }

export interface CompanionTravelLeg {
    from: string
    to: string
    exit: GroundExit | { portal: PortalEndpointSnapshot } | undefined
    portalId: string | undefined
    plannedAt: number
}

export function advanceCompanionTravel(
    character: GameCharacter,
    target: string | GameCharacter,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number
): GameEventPayload[] {
    const destination = typeof target === 'string' ? target : target.locationId
    const portal =
        typeof target === 'string' || world.requestPortalUse === undefined
            ? undefined
            : world.followedPortalFor?.(target, character.locationId, now)
                  ?.source
    const leg = travelLeg(character, destination, portal, state, world, now)
    let exit = leg.exit
    if (exit !== undefined && 'portal' in exit) {
        const events = advancePortalLeg(
            character,
            exit.portal,
            state,
            world,
            now
        )
        if (events !== undefined) {
            return events
        }
        exit = travelExit(
            character,
            destination,
            world.navigationFor(character),
            world
        )
        leg.exit = exit
    }
    advanceGroundLeg(character, exit, state, world, now)
    return []
}

function travelLeg(
    character: GameCharacter,
    destination: string,
    portal: PortalEndpointSnapshot | undefined,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number
): CompanionTravelLeg {
    const current = state.regionalLeg
    const portalId = portal?.id
    if (
        current?.from === character.locationId &&
        current.to === destination &&
        current.portalId === portalId &&
        (current.exit !== undefined || now < current.plannedAt + 1_000)
    ) {
        return current
    }
    if (current?.portalId !== portalId) {
        character.clearPath()
        character.setMoveInput({ x: 0, y: 0 })
        state.lastPlanAt = -Infinity
    }
    const next = {
        from: character.locationId,
        to: destination,
        plannedAt: now,
        portalId,
        exit:
            portal !== undefined
                ? { portal }
                : travelExit(
                      character,
                      destination,
                      world.navigationFor(character),
                      world
                  ),
    }
    state.regionalLeg = next
    return next
}

function advanceGroundLeg(
    character: GameCharacter,
    exit: GroundExit | undefined,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number
): void {
    if (exit === undefined) {
        character.setPath([])
        return
    }
    const navigation = world.navigationFor(character)
    if ('passage' in exit) {
        const { passage } = exit
        planCompanionPath(
            character,
            dungeonPassageApproach(character.position, passage),
            state,
            world,
            now,
            (tile) => outsideUnchosenPassages(navigation, tile, passage)
        )
        return
    }
    if (distance(character.position, exit.point) <= 1) {
        character.setMoveInput(WORLD_DIRECTIONS[exit.direction])
        return
    }
    planCompanionPath(character, exit.point, state, world, now, (tile) =>
        outsideUnchosenPassages(navigation, tile)
    )
}

function advancePortalLeg(
    character: GameCharacter,
    portal: PortalEndpointSnapshot,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number
): GameEventPayload[] | undefined {
    if (!canUsePassage(character, now)) {
        return []
    }
    const navigation = world.navigationFor(character)
    if (!withinPortalReach(character.position, portal.position, navigation)) {
        if (!character.hasPath() || now - state.lastPlanAt >= 300) {
            character.setPath(
                pathToPortal(character, portal.position, navigation)
            )
            state.lastPlanAt = now
        }
        return character.hasPath() ? [] : undefined
    }
    const events = world.requestPortalUse?.(character, portal.id, now) ?? []
    if (character.locationId === portal.locationId) {
        return undefined
    }
    delete state.regionalLeg
    return events
}

function pathToPortal(
    character: GameCharacter,
    endpoint: Vector2,
    navigation: NavigationService
): Vector2[] {
    const findPath = (point: Vector2) =>
        findActorPath(
            navigation,
            character,
            point,
            character.position,
            (tile) => outsideUnchosenPassages(navigation, tile)
        )
    const exact = findPath(endpoint)
    if (exact.length > 0) {
        return exact
    }
    const candidates = nearbyDestinations(
        endpoint,
        navigation,
        canAutoOpenDoors(character),
        PORTAL_INTERACTION_TILES
    ).sort(
        (first, second) =>
            distance(character.position, first) -
            distance(character.position, second)
    )
    for (const point of candidates) {
        if (!withinPortalReach(point, endpoint, navigation)) {
            continue
        }
        const path = findPath(point)
        if (path.length > 0) {
            return path
        }
    }
    return []
}

function travelExit(
    character: GameCharacter,
    destination: string,
    navigation: NavigationService,
    world: CompanionWorld
): GroundExit | undefined {
    const from = character.locationId
    const next =
        world.nextLocationToward?.(from, destination) ??
        regionalRoute(from, destination)?.[1]
    if (next === undefined) {
        return undefined
    }
    const passage = dungeonPassageTo(navigation, next)
    return passage !== undefined
        ? { passage }
        : regionalExit(
              character.position,
              from,
              next,
              navigation,
              undefined,
              (point) =>
                  findActorPath(
                      navigation,
                      character,
                      point,
                      character.position,
                      (tile) => outsideUnchosenPassages(navigation, tile)
                  )
          )
}

export function atCompanionAnchor(
    character: GameCharacter,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number
): boolean {
    if (
        character.locationId !== state.anchorLocation ||
        distance(character.position, state.anchor) <= 1
    ) {
        return true
    }
    planCompanionPath(character, state.anchor, state, world, now)
    return false
}

export function planCompanionPath(
    character: GameCharacter,
    target: Vector2,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number,
    canVisit?: (tile: TileCoordinate) => boolean
): void {
    if (character.hasPath() && now - state.lastPlanAt < 300) {
        return
    }
    character.setPath(
        findActorPath(
            world.navigationFor(character),
            character,
            target,
            character.position,
            canVisit
        )
    )
    state.lastPlanAt = now
}
