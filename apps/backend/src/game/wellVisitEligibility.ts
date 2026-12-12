import type { GameCharacter } from './character'
import { snapshotControl } from './characterControl'
import { satietyNeedsFood } from './characterHunger'
import { residentWellVisitRules } from './cityResidents'
import type { CharacterController } from './controllers'
import { cityGuard } from './crimeRules'
import { isCityResident } from './deathCause'
import { equipmentChangeFor } from './equipmentChange'
import type { GameRoom } from './room'
import { canPerformSkillAction } from './skillProgression'
import { economyWorkerController } from './workerRequestIncidents'

export function canVisitWell(
    room: GameRoom,
    actor: GameCharacter,
    controller: CharacterController,
    now: number
): boolean {
    if (
        !isCityResident(actor) ||
        !satietyNeedsFood(actor, residentWellVisitRules.satietyThreshold) ||
        !canTakeRoutineBreak(room, actor, now)
    ) {
        return false
    }
    return freeFromWork(room, actor, controller)
}

function freeFromWork(
    room: GameRoom,
    actor: GameCharacter,
    controller: CharacterController
): boolean {
    const { cities, economy, furnace, pendingFarmSow } =
        room.adventureForWorkers()
    const work = room.workerRequests.forWorker(actor.id)
    return (
        cities.definition(actor.locationId) !== undefined &&
        (work === null ||
            work.stage === 'completed' ||
            work.stage === 'cancelled') &&
        room.construction.activeTarget(actor) === undefined &&
        pendingFarmSow(actor) === undefined &&
        economyWorkerController(controller)?.meals.tracksMeal !== true &&
        !economy.hasWorkOrder(actor.id) &&
        !economy.bakery.has(actor.id) &&
        !furnace.attendingAsSmith(actor)
    )
}

export function canTakeRoutineBreak(
    room: GameRoom,
    actor: GameCharacter,
    now: number
): boolean {
    const { society, citySafety, merchantVisits } = room.social
    return (
        independentlyControlled(actor) &&
        canPerformSkillAction(actor, now) &&
        equipmentChangeFor(actor) === undefined &&
        snapshotControl(actor).mode === 'none' &&
        !citySafety.guard.handles(actor) &&
        !guardAwaitingReport(room, actor) &&
        !merchantVisits.has(actor.id) &&
        !society.controlsVisit(actor) &&
        room.findVisibleTarget(actor, 240, now) === undefined
    )
}

function guardAwaitingReport(room: GameRoom, actor: GameCharacter): boolean {
    return (
        cityGuard(actor) &&
        room
            .charactersFor(actor)
            .some((resident) =>
                room.social.citySafety.guard.reporting(resident)
            )
    )
}

function independentlyControlled(actor: GameCharacter): boolean {
    const companion = actor.soul.companion
    return (
        actor.soul.controlSource === 'script' &&
        companion?.leaderId == null &&
        (companion?.order === undefined || companion.order === 'idle')
    )
}
