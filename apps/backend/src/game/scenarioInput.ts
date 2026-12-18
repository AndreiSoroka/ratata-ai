import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { stopFieldWorkEnergyWait } from './fieldWorkRecovery'
import { clearMovementInputHistory } from './movementInputHistory'
import { holdsProfessionAction } from './professionAction'
import { releaseScenarioCart } from './scenarioCart'
import { cancelScenarioFollow, type ScenarioRuntime } from './scenarioState'

export function pauseScenario(
    actor: GameCharacter,
    run: ScenarioRuntime | undefined
): void {
    if (run?.snapshot.status === 'running') {
        run.snapshot.status = 'paused'
        stopScenarioControl(actor, run)
    }
}

export function resumeScenario(
    actor: GameCharacter,
    run: ScenarioRuntime,
    now: number
): string | null {
    if (run.snapshot.status !== 'paused') {
        return 'Этот сценарий не приостановлен.'
    }
    cancelCharacterControl(actor)
    run.snapshot.status = 'running'
    run.lastAt = now
    run.step.previousDistance = Infinity
    run.step.lastPlanAt = -Infinity
    return null
}

export function stopScenarioControl(
    actor: GameCharacter,
    run: ScenarioRuntime
): void {
    if (run.step.farmSowing?.state === 'pending') {
        actor.interruptWork?.()
    }
    stopFieldWorkEnergyWait(actor, 'scenario')
    cancelScenarioFollow(actor, run)
    actor.clearPath()
    actor.setMoveInput({ x: 0, y: 0 })
}

export function finishScenarioControl(
    actor: GameCharacter,
    run: ScenarioRuntime
): void {
    stopScenarioControl(actor, run)
    releaseScenarioCart(actor, run)
}

export function releaseScenarioInput(
    actor: GameCharacter,
    running: boolean,
    receivedAt?: number
): null {
    if (!running && !holdsProfessionAction(actor, 'cartography')) {
        cancelCharacterControl(actor, { preserveFurnace: true })
    }
    if (!running && actor.movement.dashUntil !== 0) {
        clearMovementInputHistory(actor)
        actor.movement.dashUntil = 0
    }
    actor.setMoveInput({ x: 0, y: 0 }, receivedAt)
    return null
}
