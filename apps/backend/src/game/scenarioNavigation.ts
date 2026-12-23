import {
    type AuthoredPhrase,
    type MapSummary,
    type Vector2,
    WORLD_DIRECTIONS,
    WORLD_LOCATION_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { findActorPath } from './doorNavigation'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { regionalCartExit, regionalExit } from './regionalNavigation'
import type { GameRoom } from './room'
import { scenarioReason } from './scenarioFeedback'
import type { ScenarioStepState } from './scenarioState'

interface ScenarioRoute {
    step: Pick<
        ScenarioStepState,
        | 'previousLocation'
        | 'previousPosition'
        | 'previousDistance'
        | 'lastPlanAt'
        | 'cartExit'
    >
}

export interface ScenarioOutcome {
    state: 'done' | 'progress' | 'waiting' | 'blocked' | 'skipped'
    reason?: AuthoredPhrase
}
/** Crosses authored adjacent locations with ordinary movement; never writes position. */
export function navigateScenario(
    actor: GameCharacter,
    run: ScenarioRoute,
    room: GameRoom,
    locationId: string,
    point: Vector2,
    radius: number,
    now: number
): ScenarioOutcome {
    const navigation = room.navigationFor(actor)
    if (actor.locationId !== locationId) {
        return travelToward(actor, run, room, locationId, now)
    }
    if (!pointInsideLocation(point, navigation)) {
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        return {
            state: 'blocked',
            reason: scenarioReason('scenario.pointOutOfBounds'),
        }
    }
    const remaining = distance(actor.position, point)
    if (
        remaining <= radius &&
        navigation.hasLineOfSight(actor.position, point)
    ) {
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        return { state: 'done' }
    }
    const progress = madeProgress(actor, run, remaining)
    if (!actor.hasPath() || now - run.step.lastPlanAt >= 1000) {
        actor.setPath(pathToReach(actor, room, point, radius))
        run.step.lastPlanAt = now
    }
    return {
        state: progress ? 'progress' : 'blocked',
        reason: actor.hasPath()
            ? scenarioReason('scenario.noProgress')
            : scenarioReason('scenario.noPath'),
    }
}

function pointInsideLocation(
    point: Vector2,
    navigation: NavigationService
): boolean {
    const clamped = navigation.clampWorld(point)
    return point.x === clamped.x && point.y === clamped.y
}
function madeProgress(
    actor: GameCharacter,
    run: ScenarioRoute,
    remaining: number
): boolean {
    const changedLocation = actor.locationId !== run.step.previousLocation
    const progressed =
        changedLocation ||
        distance(actor.position, run.step.previousPosition) >= 0.1
    run.step.previousLocation = actor.locationId
    run.step.previousPosition = { ...actor.position }
    run.step.previousDistance = remaining
    return progressed
}
function pathToReach(
    actor: GameCharacter,
    room: GameRoom,
    point: Vector2,
    radius: number
): Vector2[] {
    const nav = room.navigationFor(actor)
    const direct = findActorPath(nav, actor, point)
    if (direct.length > 0) {
        return direct
    }
    const tile = nav.worldToTile(point)
    const cells =
        Math.ceil(radius / Math.min(nav.grid.tileWidth, nav.grid.tileHeight)) +
        1
    const candidates: Vector2[] = []
    for (let y = -cells; y <= cells; y += 1) {
        for (let x = -cells; x <= cells; x += 1) {
            const candidate = nav.tileToWorld({ x: tile.x + x, y: tile.y + y })
            if (
                distance(candidate, point) <= radius &&
                nav.hasLineOfSight(candidate, point)
            ) {
                candidates.push(candidate)
            }
        }
    }
    candidates.sort(
        (a, b) => distance(actor.position, a) - distance(actor.position, b)
    )
    for (const candidate of candidates) {
        const path = findActorPath(nav, actor, candidate)
        if (path.length > 0) {
            return path
        }
    }
    return []
}
function travelToward(
    actor: GameCharacter,
    run: ScenarioRoute,
    room: GameRoom,
    locationId: string,
    now: number
): ScenarioOutcome {
    const current = WORLD_LOCATION_DEFINITIONS.find(
        (entry) => entry.id === actor.locationId
    )
    const target = WORLD_LOCATION_DEFINITIONS.find(
        (entry) => entry.id === locationId
    )
    if (current === undefined || target === undefined) {
        return {
            state: 'blocked',
            reason: scenarioReason('scenario.unknownLocation'),
        }
    }
    if (actor.cart !== undefined) {
        return travelCartToward(actor, run, room, locationId, now)
    }
    const neighbors = WORLD_LOCATION_DEFINITIONS.filter(
        (entry) =>
            Math.abs(entry.column - current.column) +
                Math.abs(entry.row - current.row) ===
            1
    )
    const next = neighbors.sort(
        (a, b) =>
            Math.abs(a.column - target.column) +
            Math.abs(a.row - target.row) -
            (Math.abs(b.column - target.column) + Math.abs(b.row - target.row))
    )[0]
    if (next === undefined) {
        return {
            state: 'blocked',
            reason: scenarioReason('scenario.noCrossing'),
        }
    }
    const direction = {
        x: next.column - current.column,
        y: next.row - current.row,
    }
    const navigation = room.navigationFor(actor)
    const edge = crossingEdge(actor.position, direction, navigation.summary)
    const remaining = distance(actor.position, edge)
    const progressed = madeProgress(actor, run, remaining)
    if (remaining <= 1) {
        actor.setMoveInput(direction)
        return {
            state: progressed ? 'progress' : 'blocked',
            reason: scenarioReason('scenario.crossingPending'),
        }
    }
    if (!actor.hasPath() || now - run.step.lastPlanAt >= 1000) {
        const direct = findActorPath(navigation, actor, edge)
        const exit =
            direct.length === 0
                ? regionalExit(
                      actor.position,
                      actor.locationId,
                      next.id,
                      navigation
                  )
                : undefined
        actor.setPath(
            exit === undefined
                ? direct
                : findActorPath(navigation, actor, exit.point)
        )
        run.step.lastPlanAt = now
    }
    return {
        state: progressed ? 'progress' : 'blocked',
        reason: scenarioReason('scenario.exitUnreachable'),
    }
}

function travelCartToward(
    actor: GameCharacter,
    run: ScenarioRoute,
    room: GameRoom,
    targetId: string,
    now: number
): ScenarioOutcome {
    const step = run.step
    if (
        step.cartExit?.locationId !== actor.locationId ||
        step.cartExit.targetId !== targetId ||
        now - step.lastPlanAt >= 1000
    ) {
        const exit = regionalCartExit(actor, targetId, room)
        step.lastPlanAt = now
        step.cartExit = {
            locationId: actor.locationId,
            targetId,
            ...(exit === undefined ? {} : { exit }),
        }
        if (exit !== undefined) {
            actor.setPath(
                findActorPath(room.navigationFor(actor), actor, exit.point)
            )
        }
    }
    const { exit } = step.cartExit
    if (exit === undefined) {
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        return {
            state: 'blocked',
            reason: scenarioReason('scenario.noCartRoad'),
        }
    }
    const remaining = distance(actor.position, exit.point)
    const progressed = madeProgress(actor, run, remaining)
    if (remaining <= 1) {
        actor.clearPath()
        actor.setMoveInput(WORLD_DIRECTIONS[exit.direction])
    }
    return {
        state: progressed ? 'progress' : 'blocked',
        reason: scenarioReason('scenario.cartCrossingFailed'),
    }
}

function crossingEdge(
    position: Vector2,
    direction: Vector2,
    summary: MapSummary
): Vector2 {
    return {
        x:
            direction.x < 0
                ? summary.tileWidth / 2
                : direction.x > 0
                  ? summary.worldWidth - summary.tileWidth / 2
                  : Math.min(
                        summary.worldWidth - summary.tileWidth / 2,
                        Math.max(summary.tileWidth / 2, position.x)
                    ),
        y:
            direction.y < 0
                ? summary.tileHeight / 2
                : direction.y > 0
                  ? summary.worldHeight - summary.tileHeight / 2
                  : Math.min(
                        summary.worldHeight - summary.tileHeight / 2,
                        Math.max(summary.tileHeight / 2, position.y)
                    ),
    }
}
