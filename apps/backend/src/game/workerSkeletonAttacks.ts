import type { GameEventPayload } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { publicCombatHit } from './combatWitnesses'
import { canTargetByFaction } from './factions'
import type { GameRoom } from './room'
import type { WorkerIncident } from './workerRequestData'

export interface WorkerSkeletonAttack {
    receipt: string
    attacker: GameCharacter
    worker: GameCharacter
    point: WorkerIncident['attackPoint']
}

export function resolvedWorkerSkeletonAttack(
    event: GameEventPayload,
    room: GameRoom,
    now: number
): WorkerSkeletonAttack | undefined {
    const outcome = attackOutcome(event, room)
    if (outcome === undefined) {
        return undefined
    }
    const { attacker, worker, impact, receipt } = outcome
    if (
        !presentCombatant(attacker) ||
        !presentCombatant(worker) ||
        (!worker.alive && impact === undefined) ||
        !hostileSkeletonAt(attacker, worker, event.locationId, now)
    ) {
        return undefined
    }
    return {
        receipt,
        attacker,
        worker,
        point: {
            locationId: worker.locationId,
            position: { ...(impact ?? worker.position) },
        },
    }
}

function attackOutcome(event: GameEventPayload, room: GameRoom) {
    const hit = publicCombatHit(room, event)
    if (hit !== undefined) {
        return {
            receipt: actionId(event) ?? hit.id,
            attacker: hit.attacker,
            worker: hit.target,
            impact: hit.impact,
        }
    }
    const receipt = nonDamageReceipt(event)
    if (receipt === undefined) {
        return undefined
    }
    return {
        receipt,
        attacker: room.getCharacter(event.actorId ?? ''),
        worker: room.getCharacter(event.targetId ?? ''),
        impact: undefined,
    }
}

function presentCombatant(
    actor: GameCharacter | undefined
): actor is GameCharacter {
    return (
        actor !== undefined &&
        actor.trainingTarget === undefined &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        (actor.controllerKind !== 'network_player' || actor.connected)
    )
}

function hostileSkeletonAt(
    attacker: GameCharacter,
    worker: GameCharacter,
    locationId: string | undefined,
    now: number
): boolean {
    return (
        attacker.archetype === 'skeleton' &&
        attacker.locationId === worker.locationId &&
        (locationId ?? worker.locationId) === worker.locationId &&
        canTargetByFaction(attacker, worker, now)
    )
}

function nonDamageReceipt(event: GameEventPayload): string | undefined {
    const absorbed =
        event.kind === 'absorb' &&
        event.statusId === 'barrier' &&
        event.amount !== undefined &&
        Number.isFinite(event.amount) &&
        event.amount > 0
    if (absorbed || event.kind === 'miss' || event.kind === 'parry') {
        return actionId(event)
    }
    return undefined
}

function actionId(event: GameEventPayload): string | undefined {
    return event.actionId === '' ? undefined : event.actionId
}
