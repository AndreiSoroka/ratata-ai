import type { GameCharacter } from '../game/character'
import { isNpcQuestDecision } from '../game/npcQuestCommands'
import { questTransferReachable } from '../game/npcQuestTypes'
import type { GameRoom } from '../game/room'
import type { NpcHeardSpeech } from '../game/roomNpcConversations'
import { projectBoardOrders, projectContracts } from './contractProjection'
import type { NpcAiObservation } from './observationTypes'
import type { NpcAiActorState } from './runtimeState'
import type { NpcReplyProblem } from './turnInformation'
import type { NpcAiContext, NpcAiReply, NpcQuestIntent } from './types'

export function questLookupContext(
    room: GameRoom,
    actor: GameCharacter,
    event: NpcHeardSpeech | undefined,
    now: number
): Pick<NpcAiContext, 'questLookup'> {
    if (
        event?.channel !== 'say' ||
        event.system === true ||
        (event.nearby !== 'addressed' && event.questBroadcast !== true)
    ) {
        return {}
    }
    return {
        questLookup: room.social.whispers.available(
            actor,
            room.getCharacter(event.senderId),
            now
        )
            ? 'available'
            : 'approach',
    }
}

export function speakerContracts(
    room: GameRoom,
    issuer: GameCharacter,
    partnerId: string,
    now: number,
    query: string
) {
    const speaker = room.getCharacter(partnerId)
    return {
        ...projectContracts(
            room.social.conversation(issuer.id, partnerId, now),
            query
        ),
        inTransferRange:
            speaker !== undefined &&
            questTransferReachable(speaker, issuer, room),
    }
}

export function projectNearbyQuestDialogue(
    room: GameRoom,
    actor: GameCharacter,
    event: NpcHeardSpeech | undefined,
    now: number,
    observation: NpcAiObservation
): void {
    if (hasBroadcastQuestAccess(event)) {
        observation.contracts = speakerContracts(
            room,
            actor,
            event.senderId,
            now,
            event.text
        )
        return
    }
    if (event?.nearby === 'addressed' && event.ambiguous !== true) {
        const id = event.senderId
        const { availableOrders } = room.social.conversation(actor.id, id, now)
        if (availableOrders !== undefined) {
            observation.contracts = {
                availableOrders: projectBoardOrders(availableOrders),
            }
        }
        observation.social = {
            hasQuestInvitation:
                room.social.quests.invitationFor(actor.id, id, now) !== null,
        }
    }
}

/** A public lookup redirects only one reply and only for the chosen quest purpose. */
export function hasBroadcastQuestAccess(
    event: NpcHeardSpeech | undefined
): event is NpcHeardSpeech & { questIntent: NpcQuestIntent } {
    return (
        event?.questBroadcast === true &&
        event.nearby === 'broadcast' &&
        event.channel === 'whisper' &&
        event.questIntent !== undefined
    )
}

const questDecisions: Record<NpcQuestIntent, readonly string[]> = {
    progress: ['quest_clarify'],
    turn_in: ['quest_clarify', 'quest_turn_in_request'],
    offer: ['quest_clarify', 'quest_board_offer'],
}

/** Redirecting a broadcast is not consent to continue an unrelated private errand. */
export function restrictBroadcastQuestAnswer(
    context: NpcAiContext,
    event: NpcHeardSpeech | undefined
): void {
    if (!hasBroadcastQuestAccess(event)) {
        return
    }
    context.task = null
    context.facts = []
    if (context.taskConsent !== undefined) {
        context.taskConsent.allowed = ['none']
    }
    delete context.commandCapabilities
    const { observation } = context
    if (observation.capabilities !== undefined) {
        observation.capabilities.intentions = [
            ...questDecisions[event.questIntent],
        ]
    }
    for (const target of observation.targets) {
        target.commands = []
    }
}

function extraActions(reply: NpcAiReply): boolean {
    return (
        (reply.taskAcceptance ?? 'none') !== 'none' ||
        reply.companionOrder != null ||
        reply.waitMode != null ||
        reply.offerService != null ||
        reply.personMemoryUpdate != null ||
        reply.relationshipSignal != null
    )
}

export function broadcastQuestProblem(
    state: NpcAiActorState,
    reply: NpcAiReply
): NpcReplyProblem | undefined {
    const event = state.dialogue
    if (event?.questBroadcast !== true) {
        return undefined
    }
    if (!hasBroadcastQuestAccess(event)) {
        return reply.decision !== null && isNpcQuestDecision(reply.decision)
            ? {
                  code: 'command_unavailable',
                  reason: {
                      code: 'quest_public',
                      detail: 'Keep personal orders private. Ask the speaker to come closer and address you directly.',
                  },
              }
            : undefined
    }
    if (
        extraActions(reply) ||
        (reply.decision !== null &&
            !questDecisions[event.questIntent].includes(reply.decision.type))
    ) {
        return { code: 'command_unavailable' }
    }
    return undefined
}
