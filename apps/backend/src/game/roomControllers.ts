import type { GameCharacter } from './character'
import { advanceCharacterControl } from './characterControl'
import { cityForagingFor } from './cityAppleForaging'
import type { CharacterController } from './controllers'
import { EchoController } from './echoController'
import { equipmentChangeFor } from './equipmentChange'
import { canYieldWhileIdle, isNpcIdle } from './idleNpcSpacing'
import { tryUseNpcLoot } from './npcLootPolicy'
import type { GameRoom } from './room'
import type { SimulationContext } from './roomSimulation'
import { slimeFeedingFor } from './roomSlimeFeeding'
import { wellVisitsFor } from './roomWellVisits'
import { interruptTravelFood } from './travelFood'
import { isFollowingCompanion } from './travelMeals'
import { pauseWorkerActivity } from './workerActivityState'
import { WORKER_SETTLEMENT_PROFILES } from './workerRequestData'
import { economyWorkerController } from './workerRequestIncidents'

export function advanceControllers(
    context: SimulationContext,
    reacting: ReadonlySet<string>,
    conversations: ReadonlySet<string>
): Set<string> {
    const { characters, controllers, room, now } = context
    const foraging = cityForagingFor(room)
    foraging.update(characters.values(), now)
    const yielding = new Set<string>()
    for (const [id, controller] of controllers) {
        const character = characters.get(id)
        if (character === undefined) {
            room.scenarios.defer(id, now)
            continue
        }
        if (controller instanceof EchoController) {
            controller.update(character, room, now, conversations.has(id))
            continue
        }
        if (priorityOwnsTick(context, character, reacting.has(id))) {
            interruptTravelFood(character)
            foraging.interrupt(character)
            continue
        }
        if (
            advanceResidentRoutine(
                context,
                controller,
                character,
                conversations.has(id)
            )
        ) {
            interruptTravelFood(character)
            continue
        }
        room.scenarios.advancePolicy(character, controller, room, now)
        recordIdleYield(character, room, now, yielding)
    }
    room.social.workerPayouts.reconcile(now)
    const visitor = wellVisitsFor(room).finishTick(now)
    if (visitor !== undefined) {
        yielding.delete(visitor.id)
    }
    return yielding
}

function priorityOwnsTick(
    context: SimulationContext,
    actor: GameCharacter,
    reacting: boolean
): boolean {
    const { companions, room, now } = context
    const id = actor.id
    if (prepareSafetyOrMeal(context, actor)) {
        room.scenarios.defer(id, now)
        return true
    }
    if (room.social.exchanges.isPaused(id)) {
        pauseWorkerActivity(actor, 'exchange', now)
    } else if (reacting) {
        pauseWorkerActivity(actor, 'reaction', now)
    } else if (companions.blocksScenario(actor, now, room)) {
        pauseWorkerActivity(actor, 'control', now)
        advanceCharacterControl(actor, room, now)
    } else {
        return false
    }
    room.scenarios.defer(id, now)
    return true
}

function advanceResidentRoutine(
    context: SimulationContext,
    controller: CharacterController,
    actor: GameCharacter,
    conversing: boolean
): boolean {
    const { room, now } = context
    const { id } = actor
    const wellVisits = wellVisitsFor(room)
    const foraging = cityForagingFor(room)
    if (
        !conversing &&
        room.scenarios.busy(id) &&
        !room.scenarios.busy(id, true) &&
        wellVisits.advance(actor, controller, now)
    ) {
        foraging.interrupt(actor)
        room.scenarios.defer(id, now)
        return true
    }
    if (scenarioOwnsTick(controller, actor, room, conversing, now)) {
        foraging.interrupt(actor)
        return true
    }
    if (conversing) {
        foraging.interrupt(actor)
        pauseWorkerActivity(actor, 'conversation', now)
        return true
    }
    if (advanceCharacterControl(actor, room, now)) {
        foraging.interrupt(actor)
        pauseWorkerActivity(actor, 'control', now)
        return true
    }
    if (advanceCivilianController(context, actor)) {
        return true
    }
    if (actor.tags.has('cleric')) {
        room.scenarios.advancePolicy(actor, controller, room, now)
    }
    return wellVisits.advance(actor, controller, now)
}

function prepareSafetyOrMeal(
    { companions, room, now }: SimulationContext,
    actor: GameCharacter
): boolean {
    const eating = slimeFeedingFor(room)?.hold(actor, now) === true
    return companions.prepareSafety(actor, room, now) || eating
}

function advanceCivilianController(
    { room, companions, now }: SimulationContext,
    actor: GameCharacter
): boolean {
    const foraging = cityForagingFor(room)
    if (
        room.social.citySafety.guard.advance(actor, now) ||
        room.social.merchantVisits.advance(actor, now)
    ) {
        foraging.interrupt(actor)
        return true
    }
    if (room.social.society.controlsVisit(actor)) {
        foraging.interrupt(actor)
        pauseWorkerActivity(actor, 'conversation', now)
        return true
    }
    if (advancePayoutVisit(actor, room, now)) {
        foraging.interrupt(actor)
        return true
    }
    if (
        room.social.npcSpeech.hasRequest(actor.id) ||
        room.social.npcSpeech.turns.hasPendingFor(actor) ||
        companions.hasActiveLease(actor, now, room)
    ) {
        foraging.interrupt(actor)
    } else if (foraging.advance(actor, now)) {
        return true
    }
    return advanceIdleController(actor, room, now)
}

function advanceIdleController(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    if (
        actor.id === 'npc_magic_slime_1' &&
        !isFollowingCompanion(actor) &&
        slimeFeedingFor(room)?.seek(actor, now) === true
    ) {
        return true
    }
    return (
        actor.controllerKind === 'scripted' &&
        (equipmentChangeFor(actor) !== undefined ||
            (isNpcIdle(actor, now) &&
                (actor.soul.companion?.order === undefined ||
                    actor.soul.companion.order === 'idle') &&
                tryUseNpcLoot(actor, room, now)))
    )
}

function advancePayoutVisit(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    return (
        WORKER_SETTLEMENT_PROFILES.some(
            ({ clerkId, cityId }) =>
                clerkId === actor.id && cityId === actor.locationId
        ) &&
        !wellVisitsFor(room).controls(actor) &&
        !room.social.npcSpeech.turns.hasPendingFor(actor) &&
        !room.social.exchanges.isBusy(actor.id) &&
        room.social.workerPayouts.advance(actor, now)
    )
}

function scenarioOwnsTick(
    controller: CharacterController,
    actor: GameCharacter,
    room: GameRoom,
    conversing: boolean,
    now: number
): boolean {
    if (
        !conversing &&
        room.scenarios.busy(actor.id) &&
        economyWorkerController(controller)?.advanceIncident(
            actor,
            room,
            now
        ) === true
    ) {
        room.scenarios.defer(actor.id, now)
        return true
    }
    if (!room.scenarios.advance(actor, room, now, conversing)) {
        return false
    }
    pauseWorkerActivity(actor, 'scenario', now)
    return true
}

function recordIdleYield(
    character: GameCharacter,
    room: GameRoom,
    now: number,
    yielding: Set<string>
): void {
    if (!canYieldWhileIdle(character, now)) {
        return
    }
    const stage = room.workerRequests.forWorker(character.id)?.stage
    if (stage === undefined || stage === 'completed' || stage === 'cancelled') {
        yielding.add(character.id)
    }
}
