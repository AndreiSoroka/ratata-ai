import type {
    GuildQuestSnapshot,
    WorkRequestSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { canObserveRoomCharacter } from './characterSight'
import type { PartyService } from './parties'
import { available } from './partyRules'
import type { GameRoom } from './room'
import { canContactGuild } from './roomWorkerRequests'
import { canConverseWithNpc, speechAvailable } from './socialSpeech'
import { atClerk } from './workerRequestSafety'

export interface WorkerPayoutContext {
    room: GameRoom
    parties: PartyService
    actors: () => Iterable<GameCharacter>
}

type ReadyJob = GuildQuestSnapshot & { workRequest: WorkRequestSnapshot }

function readyJob(
    room: GameRoom,
    clerk: GameCharacter,
    job: GuildQuestSnapshot
): job is ReadyJob {
    const request = job.workRequest
    if (
        job.status !== 'ready' ||
        job.issuerId !== clerk.id ||
        request?.stage !== 'ready' ||
        !request.proofAccepted ||
        request.clerkId !== clerk.id ||
        request.cityId !== clerk.locationId
    ) {
        return false
    }
    const worker = room.getCharacter(request.workerId)
    return (
        worker !== undefined &&
        speechAvailable(worker) &&
        worker.locationId === clerk.locationId
    )
}

function payableJobs(
    { room, parties }: WorkerPayoutContext,
    clerk: GameCharacter,
    player: GameCharacter,
    now: number
): ReadyJob[] {
    if (
        !available(player) ||
        player.locationId !== clerk.locationId ||
        room.getCharacter(player.id) !== player ||
        room.getCharacter(clerk.id) !== clerk ||
        clerk.controllerKind === 'network_player' ||
        clerk.soul.controlSource === 'human' ||
        !speechAvailable(clerk) ||
        !canObserveRoomCharacter(
            clerk,
            player,
            room.navigationFor(clerk),
            now
        ) ||
        parties.contractGroup(player.id).leaderId !== player.id
    ) {
        return []
    }
    // The party view resolves the live worker claim by group key; public requests exclude it.
    return parties
        .boardActiveJobs(player.id)
        .filter((job): job is ReadyJob => readyJob(room, clerk, job))
}

export function readyWorkerPayouts(
    context: WorkerPayoutContext,
    clerk: GameCharacter,
    now: number
): Array<{ player: GameCharacter; requestId: string }> {
    const recipients = []
    for (const player of context.room.charactersFor(clerk)) {
        for (const job of payableJobs(context, clerk, player, now)) {
            recipients.push({ player, requestId: job.workRequest.id })
        }
    }
    return recipients
}

/** Re-read the leader and claim at contact. Ordinary guild settlement owns safety, assets and receipts. */
export function settleWorkerPayout(
    context: WorkerPayoutContext,
    clerk: GameCharacter,
    player: GameCharacter,
    requestId: string,
    now: number
): boolean {
    const { room, parties } = context
    const job = payableJobs(context, clerk, player, now).find(
        ({ workRequest }) => workRequest.id === requestId
    )
    if (
        job === undefined ||
        !canConverseWithNpc(
            player,
            clerk,
            room.navigationFor(player),
            now,
            48
        ) ||
        !canContactGuild(player, clerk, room)
    ) {
        return false
    }
    const worker = room.getCharacter(job.workRequest.workerId)
    if (worker === undefined || !atClerk(worker, clerk.id, room)) {
        return false
    }
    const events = parties.handle(
        player,
        { type: 'guild_turn_in', instanceId: job.instanceId },
        context.actors(),
        now
    )
    room.publishEvents(events)
    return room.workerRequests.snapshot(requestId)?.stage === 'completed'
}
