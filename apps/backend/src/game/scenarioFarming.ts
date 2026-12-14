import {
    type AdventureClientMessage,
    authoredPhrase,
    FARM_INTERACTION_RANGE,
    type ScenarioStep,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { farmSowEnergy } from './farmParameters'
import type { GameRoom } from './room'
import { scenarioEventReason, scenarioReason } from './scenarioFeedback'
import { navigateScenario, type ScenarioOutcome } from './scenarioNavigation'
import { retryOutcome } from './scenarioRetries'
import type { ScenarioRuntime } from './scenarioState'
import { visibleScenarioPlot } from './scenarioTargets'

export function scenarioFarmCommand(
    step: Pick<Extract<ScenarioStep, { kind: 'farm' }>, 'action' | 'plotId'>
): Extract<AdventureClientMessage, { type: 'farm_action' }> {
    return { type: 'farm_action', plotId: step.plotId, action: step.action }
}

export function farmScenario(
    actor: GameCharacter,
    run: ScenarioRuntime,
    room: GameRoom,
    step: Extract<ScenarioStep, { kind: 'farm' }>,
    now: number
): ScenarioOutcome {
    const sow = run.step.farmSowing
    if (sow?.state === 'pending') {
        return { state: 'waiting' }
    }
    if (sow?.state === 'completed') {
        return { state: 'done' }
    }
    delete run.step.farmSowing
    const plot = visibleScenarioPlot(actor, room, step, now)
    if (plot === undefined) {
        return {
            state: 'blocked',
            reason: scenarioReason('scenario.plotNotVisible'),
        }
    }
    if (plot.phase === 'overgrown') {
        return {
            state: 'blocked',
            reason: authoredPhrase('farm.restoreRequired'),
        }
    }
    if (plot.phase === 'growing') {
        return step.action === 'sow'
            ? {
                  state: 'skipped',
                  reason: scenarioReason('scenario.plotAlreadySown'),
              }
            : {
                  state: 'waiting',
                  reason: scenarioReason('scenario.cropsUnripe'),
              }
    }
    if (plot.sowingUntil !== undefined) {
        return { state: 'waiting' }
    }
    const move = navigateScenario(
        actor,
        run,
        room,
        plot.locationId,
        plot.position,
        FARM_INTERACTION_RANGE,
        now
    )
    if (move.state !== 'done') {
        return move
    }
    return performFarmStep(actor, run, room, step, now)
}

function performFarmStep(
    actor: GameCharacter,
    run: ScenarioRuntime,
    room: GameRoom,
    step: Extract<ScenarioStep, { kind: 'farm' }>,
    now: number
): ScenarioOutcome {
    if (now < room.adventureForWorkers().workAvailableAt(actor)) {
        return { state: 'waiting' }
    }
    if (step.action === 'sow' && actor.energy < farmSowEnergy(actor)) {
        return {
            state: 'waiting',
            reason: scenarioReason('scenario.waitForEnergy'),
        }
    }
    if (now - run.step.lastActionAt < 500) {
        return retryOutcome(run)
    }
    const before = structuredClone(actor.inventory)
    const result = room.requestAdventure(actor, scenarioFarmCommand(step), now)
    run.step.lastActionAt = now
    room.publishEvents(result.events)
    if (!result.accepted) {
        run.step.lastFailure = scenarioEventReason(
            'scenario.farmUnavailable',
            result.events,
            result.error
        )
        return retryOutcome(run)
    }
    if (result.farmSowing !== undefined) {
        run.step.farmSowing = result.farmSowing
        return { state: 'waiting' }
    }
    run.ledger.acquired(before, actor.inventory)
    return { state: 'done' }
}
