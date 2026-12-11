import type {
    GameEventPayload,
    WorkerSettlementProfile,
    WorkerWorkTarget,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { PolicyController } from './companionControllers'
import type { CharacterController } from './controllers'
import { EconomyWorkerController } from './economyWorkers'
import { claimReaction } from './npcConflictObservation'
import type { GameRoom } from './room'
import { stop } from './workerNavigation'
import { recordWorkerIncidentActivity } from './workerRequestActivity'
import { createWorkerIncident } from './workerRequestCreation'
import { openIncident, type WorkerIncident } from './workerRequestData'
import { interruptWorkerTrial } from './workerRequestPolicy'
import { visibleNonSkeletonWorkThreat } from './workerRequestSafety'
import type { WorkerWorkAdapter } from './workerRequestWork'
import {
    resolvedWorkerSkeletonAttack,
    type WorkerSkeletonAttack,
} from './workerSkeletonAttacks'

export class WorkerRequestIncidents {
    public readonly requests = new Map<string, WorkerIncident>()
    public readonly byWorker = new Map<string, WorkerIncident>()
    private readonly seenSkeletonAttacks = new WeakMap<
        GameCharacter,
        Set<string>
    >()
    private nextId = 1

    public constructor(
        private readonly profiles: readonly WorkerSettlementProfile[],
        private readonly adapters: ReadonlyMap<string, WorkerWorkAdapter>
    ) {}

    public openForWork(
        actor: GameCharacter,
        job: string,
        room: GameRoom,
        now: number,
        target: WorkerWorkTarget | undefined
    ): WorkerIncident | undefined {
        const request = this.byWorker.get(actor.id)
        if (request !== undefined && openIncident(request)) {
            return request
        }
        const threat = visibleNonSkeletonWorkThreat(actor, room, now)
        return threat === undefined
            ? undefined
            : this.begin(actor, job, room, now, threat, target)
    }

    private begin(
        worker: GameCharacter,
        job: string,
        room: GameRoom,
        now: number,
        attacker: GameCharacter,
        target?: WorkerWorkTarget,
        attackPoint?: WorkerIncident['attackPoint']
    ): WorkerIncident | undefined {
        const request = createWorkerIncident(
            `worker-request-${String(this.nextId)}`,
            worker,
            job,
            room,
            now,
            this.profiles,
            this.adapters,
            attacker,
            target,
            attackPoint
        )
        if (request !== undefined) {
            this.nextId += 1
            stop(worker)
            this.requests.set(request.view.id, request)
            this.byWorker.set(worker.id, request)
        }
        return request
    }

    public observeSkeletonAttacks = (
        events: readonly GameEventPayload[],
        room: GameRoom,
        now: number,
        controllerFor: (actor: GameCharacter) => CharacterController | undefined
    ): void => {
        for (const event of events) {
            const attack = resolvedWorkerSkeletonAttack(event, room, now)
            if (attack === undefined) {
                continue
            }
            const { worker, receipt } = attack
            const controller = economyWorkerController(controllerFor(worker))
            if (
                controller !== undefined &&
                claimReaction(this.seenSkeletonAttacks, worker, receipt)
            ) {
                this.recordSkeletonAttack(attack, controller, room, now)
            }
        }
    }

    private recordSkeletonAttack(
        attack: WorkerSkeletonAttack,
        controller: EconomyWorkerController,
        room: GameRoom,
        now: number
    ): void {
        const { worker } = attack
        const incident = this.byWorker.get(worker.id)
        if (incident !== undefined && openIncident(incident)) {
            reactDuringIncident(worker, incident, now)
            return
        }
        const construction = room.construction.activeTarget(worker)
        const request = this.begin(
            worker,
            construction === undefined ? controller.job : 'builder',
            room,
            now,
            attack.attacker,
            construction ?? controller.incidentTarget,
            attack.point
        )
        if (request !== undefined) {
            worker.interruptWork?.()
            recordWorkerIncidentActivity(worker, request, now)
        }
    }
}

function reactDuringIncident(
    worker: GameCharacter,
    incident: WorkerIncident,
    now: number
): void {
    if (
        incident.view.stage === 'outbound' ||
        incident.view.stage === 'working' ||
        incident.returnReady
    ) {
        worker.interruptWork?.()
        stop(worker)
        interruptWorkerTrial(incident, now)
        recordWorkerIncidentActivity(worker, incident, now)
    } else if (incident.view.stage === 'waiting') {
        incident.stoneFallback?.stop(worker, now)
    }
}

export function economyWorkerController(
    controller: CharacterController | undefined
): EconomyWorkerController | undefined {
    const worker =
        controller instanceof PolicyController
            ? controller.fallback
            : controller
    return worker instanceof EconomyWorkerController ? worker : undefined
}
