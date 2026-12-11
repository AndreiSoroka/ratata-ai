import type { GameCharacter } from './character'
import { advanceCharacterControl } from './characterControl'
import type { CharacterController } from './controllers'
import { EchoController } from './echoController'
import { equipmentChangeFor } from './equipmentChange'
import { canYieldWhileIdle, isNpcIdle } from './idleNpcSpacing'
import { tryUseNpcLoot } from './npcLootPolicy'
import type { GameRoom } from './room'
import type { SimulationContext } from './roomSimulation'
import { slimeFeedingFor } from './roomSlimeFeeding'
import { pauseWorkerActivity } from './workerActivityState'
import { economyWorkerController } from './workerRequestIncidents'

export function advanceControllers(
    context: SimulationContext,
    reacting: ReadonlySet<string>,
    conversations: ReadonlySet<string>
): Set<string> {
    const { characters, controllers, room, now } = context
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
        if (prepareSafetyOrMeal(context, character)) {
            room.scenarios.defer(id, now)
            continue
        }
        if (room.social.exchanges.isPaused(id)) {
            pauseWorkerActivity(character, 'exchange', now)
            room.scenarios.defer(id, now)
            continue
        }
        if (reacting.has(id)) {
            pauseWorkerActivity(character, 'reaction', now)
            room.scenarios.defer(id, now)
            continue
        }
        if (context.companions.blocksScenario(character, now, room)) {
            pauseWorkerActivity(character, 'control', now)
            room.scenarios.defer(id, now)
            advanceCharacterControl(character, room, now)
            continue
        }
        if (
            scenarioOwnsTick(
                controller,
                character,
                room,
                conversations.has(id),
                now
            )
        ) {
            continue
        }
        if (conversations.has(id)) {
            pauseWorkerActivity(character, 'conversation', now)
            continue
        }
        if (advanceCharacterControl(character, room, now)) {
            pauseWorkerActivity(character, 'control', now)
            continue
        }
        if (advanceCivilianController(character, room, now)) {
            continue
        }
        room.scenarios.advancePolicy(character, controller, room, now)
        recordIdleYield(character, room, now, yielding)
    }
    return yielding
}

function prepareSafetyOrMeal(
    { companions, room, now }: SimulationContext,
    actor: GameCharacter
): boolean {
    const eating = slimeFeedingFor(room)?.hold(actor, now) === true
    return companions.prepareSafety(actor, room, now) || eating
}

function advanceCivilianController(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    if (room.social.citySafety.guard.advance(actor, now)) {
        return true
    }
    return advanceIdleController(actor, room, now)
}

function advanceIdleController(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    if (room.social.merchantVisits.advance(actor, now)) {
        return true
    }
    if (room.social.society.controlsVisit(actor)) {
        pauseWorkerActivity(actor, 'conversation', now)
        return true
    }
    if (
        actor.id === 'npc_magic_slime_1' &&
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
