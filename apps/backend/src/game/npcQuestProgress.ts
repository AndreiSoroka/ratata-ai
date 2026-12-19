import type { ItemId, QuestObjective } from '@my-game-ratata/contracts'

import {
    movementFingerprint,
    type NpcQuestEnvironment,
    type NpcQuestRecord,
    questActorAvailable,
} from './npcQuestTypes'
import { availableQuestDeliveryQuantity } from './questDelivery'

export function objectiveGoal(objective: QuestObjective): number {
    return objective.kind === 'deliver' ? objective.quantity : 1
}

export function refreshQuestProgress(
    job: NpcQuestRecord,
    environment: NpcQuestEnvironment
): void {
    if (job.view.status !== 'active' && job.view.status !== 'ready') {
        return
    }
    const group = environment.parties.contractRoster(job.view.instanceId)
    const leader =
        group.leaderId === undefined
            ? undefined
            : environment.getCharacter(group.leaderId)
    const remaining = new Map<ItemId, number>()
    for (const [index, objective] of job.draft.objectives.entries()) {
        if (objective.kind === 'deliver') {
            const { itemId, quantity } = objective
            const free =
                remaining.get(itemId) ??
                availableQuestDeliveryQuantity(leader, itemId)
            const credited = Math.min(quantity, free)
            job.view.progress[index] = credited
            remaining.set(itemId, free - credited)
        }
        if (objective.kind === 'visit') {
            refreshVisit(job, index, objective, group.members, environment)
        }
    }
    job.view.status = job.draft.objectives.every(
        (entry, index) =>
            (job.view.progress[index] ?? 0) >= objectiveGoal(entry)
    )
        ? 'ready'
        : 'active'
}

function refreshVisit(
    job: NpcQuestRecord,
    index: number,
    objective: Extract<QuestObjective, { kind: 'visit' }>,
    members: Set<string>,
    environment: NpcQuestEnvironment
): void {
    for (const id of members) {
        const actor = environment.getCharacter(id)
        if (
            !questActorAvailable(actor) ||
            actor.locationId !== objective.locationId ||
            job.baseline.get(id) === movementFingerprint(actor)
        ) {
            continue
        }
        if (
            objective.position === undefined ||
            Math.hypot(
                actor.position.x - objective.position.x,
                actor.position.y - objective.position.y
            ) <= 32
        ) {
            job.view.progress[index] = 1
        }
    }
}

export function inspectQuest(
    job: NpcQuestRecord,
    actorId: string,
    targetId: string,
    receiptId: string,
    environment: NpcQuestEnvironment
): void {
    if (
        job.view.status !== 'active' ||
        !environment.parties
            .contractRoster(job.view.instanceId)
            .members.has(actorId) ||
        job.receipts.has(receiptId)
    ) {
        return
    }
    job.receipts.add(receiptId)
    for (const [index, objective] of job.draft.objectives.entries()) {
        if (objective.kind === 'inspect' && objective.targetId === targetId) {
            job.view.progress[index] = 1
        }
    }
}
