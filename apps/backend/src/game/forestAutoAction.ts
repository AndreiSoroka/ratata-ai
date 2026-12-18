import {
    type AdventureResourceNode,
    authoredPhrase,
    isItemBroken,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { availableActor } from './autoActionTargets'
import type { GameCharacter } from './character'
import type { ControlWorld } from './controlWorld'
import {
    stopFieldWorkEnergyWait,
    waitForFieldWorkEnergy,
} from './fieldWorkRecovery'
import {
    clearForestAction,
    equipmentKey,
    type ForestAction,
    publishForestEvents,
    work,
    type WorkState,
} from './forestWorkState'
import type { GatherInspection } from './harvestWork'
import { distance } from './math'
export {
    clearForestAction,
    samePendingPlant,
    snapshotForestAction,
} from './forestWorkState'

export function setForestAction(
    actor: GameCharacter,
    action: ForestAction,
    world: ControlWorld,
    now: number
): boolean {
    const service = world.adventureForWorkers?.()
    if (!availableActor(actor, now) || service === undefined) {
        return false
    }
    const navigation = world.navigationFor(actor)
    if (action.kind === 'gather') {
        const inspection = service.inspectGather(
            actor,
            action.nodeId,
            gatherOperation(action),
            now,
            navigation
        )
        if (inspection.status === 'stop') {
            if (action.operation === 'pick_apples') {
                reportGatherProblem(service, actor, inspection)
            }
            return false
        }
    } else if (
        !service.previewPlant(actor, action.position, navigation).available
    ) {
        return false
    }
    work.set(actor, {
        action: structuredClone(action),
        locationId: actor.locationId,
        equipment: equipmentKey(actor),
        waiting: null,
        lastPlanAt: -Infinity,
        progressAt: now,
        progressPosition: { ...actor.position },
        ownsLock: false,
    })
    actor.interruptWork = () => {
        clearForestAction(actor)
    }
    actor.clearPath()
    actor.setMoveInput({ x: 0, y: 0 })
    return true
}
export function advanceForestAction(
    actor: GameCharacter,
    world: ControlWorld,
    now: number
): boolean | undefined {
    const state = work.get(actor)
    if (state === undefined) {
        return undefined
    }
    const service = world.adventureForWorkers?.()
    if (
        !availableActor(actor, now) ||
        service === undefined ||
        actor.locationId !== state.locationId ||
        equipmentKey(actor) !== state.equipment
    ) {
        clearForestAction(actor)
        return false
    }
    return state.action.kind === 'gather'
        ? advanceGather(actor, state, state.action, world, service, now)
        : advancePlant(actor, state, state.action, world, now)
}
function advanceGather(
    actor: GameCharacter,
    state: WorkState,
    action: Extract<ForestAction, { kind: 'gather' }>,
    world: ControlWorld,
    service: AdventureService,
    now: number
): boolean {
    const navigation = world.navigationFor(actor)
    const message = {
        type: 'gather',
        nodeId: action.nodeId,
        operation: gatherOperation(action),
    } as const
    const inspection = service.inspectGather(
        actor,
        message.nodeId,
        message.operation,
        now,
        navigation
    )
    if (
        inspection.status === 'energy' &&
        service.workIsAllowed(actor, message)
    ) {
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        waitForFieldWorkEnergy(actor, 'automatic', now)
        state.waiting = 'resources'
        state.progressAt = now
        return true
    }
    stopFieldWorkEnergyWait(actor, 'automatic', now)
    if (inspection.status === 'stop') {
        reportGatherProblem(service, actor, inspection)
        return finish(actor)
    }
    if (inspection.status === 'range') {
        return approach(actor, state, inspection.target, world, now)
    }
    state.progressAt = now
    if (inspection.status === 'cooldown') {
        state.waiting = 'cooldown'
        return true
    }
    state.waiting = null
    const result = service.handleResult(actor, message, [], navigation, now)
    publishForestEvents(world, result.events)
    if (!result.accepted) {
        return finish(actor)
    }
    if (message.operation === 'shake_apple_tree') {
        return finish(actor)
    }
    state.ownsLock = true
    if (message.operation === 'pick_apples') {
        return finish(actor)
    }
    if (inspection.tool !== undefined && isItemBroken(inspection.tool)) {
        return finish(actor)
    }
    const node = service.resourceSnapshot(actor.locationId, action.nodeId)[0]
    // A newly created stump is a new operation, never the next automatic strike.
    if (sourceFinished(node)) {
        return finish(actor)
    }
    return true
}
function reportGatherProblem(
    service: AdventureService,
    actor: GameCharacter,
    { reason, reasonMessage }: GatherInspection
): void {
    if (reason !== undefined) {
        service.reportWorkProblem(actor, reason, reasonMessage)
    }
}
function advancePlant(
    actor: GameCharacter,
    state: WorkState,
    action: Extract<ForestAction, { kind: 'plant_tree' }>,
    world: ControlWorld,
    now: number
): boolean {
    const service = world.adventureForWorkers?.()
    if (service === undefined) {
        return finish(actor)
    }
    const navigation = world.navigationFor(actor)
    const preview = service.previewPlant(actor, action.position, navigation)
    if (!preview.available || preview.approach === undefined) {
        const fallback = authoredPhrase('planting.noApproach')
        service.reportWorkProblem(
            actor,
            preview.reason ?? fallback.text,
            preview.reasonMessage ?? fallback.textMessage
        )
        return finish(actor)
    }
    if (distance(actor.position, preview.approach) > 3) {
        return approach(actor, state, preview.approach, world, now)
    }
    if (actor.isActionLocked(now) || service.workAvailableAt(actor) > now) {
        state.waiting = 'cooldown'
        state.progressAt = now
        return true
    }
    actor.clearPath()
    actor.setMoveInput({ x: 0, y: 0 })
    const result = service.handleResult(
        actor,
        { type: 'plant_tree', position: action.position },
        [],
        navigation,
        now
    )
    publishForestEvents(world, result.events)
    state.ownsLock = result.accepted
    // Planting is one attempt after arrival, including a rejection at the final check.
    return finish(actor)
}

function finish(actor: GameCharacter): false {
    clearForestAction(actor)
    return false
}
function approach(
    actor: GameCharacter,
    state: WorkState,
    point: Vector2 | undefined,
    world: ControlWorld,
    now: number
): boolean {
    state.waiting = 'range'
    if (distance(actor.position, state.progressPosition) >= 2) {
        state.progressPosition = { ...actor.position }
        state.progressAt = now
    }
    if (point === undefined || now - state.progressAt >= 10_000) {
        const { text, textMessage } = authoredPhrase('resource.workNoProgress')
        world
            .adventureForWorkers?.()
            .reportWorkProblem(actor, text, textMessage)
        return finish(actor)
    }
    if (actor.isActionLocked(now)) {
        state.progressAt = now
        return true
    }
    if (now - state.lastPlanAt >= 300) {
        state.lastPlanAt = now
        const path = world
            .navigationFor(actor)
            .findPathWorld(actor.position, point)
        if (path.length === 0 && distance(actor.position, point) > 3) {
            return finish(actor)
        }
        actor.setPath(path)
    }
    return true
}

function sourceFinished(node: AdventureResourceNode | undefined): boolean {
    return (
        node === undefined ||
        node.phase === 'stump' ||
        node.phase === 'removed' ||
        node.remaining <= 0
    )
}
function gatherOperation(action: Extract<ForestAction, { kind: 'gather' }>) {
    return action.operation ?? 'harvest'
}
