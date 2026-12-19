import type { GameCharacter } from '../game/character'
import type { CompanionService } from '../game/companions'
import type { GameRoom } from '../game/room'
import type { CharacterKnowledge } from './characterKnowledge'
import { cityStatusFor } from './cityStatus'
import { projectContracts } from './contractProjection'
import { audienceFilter, privatePartner } from './dialogueAudience'
import { characterKnowledgeScope } from './knowledgeScope'
import { npcAiActorAvailable, type NpcAiActorState } from './runtimeState'
import { prepareSavvaPersuasion } from './savvaDialogue'
import { NpcReplyRejected } from './taskConsent'
import type { TurnInformation } from './turnInformation'
import type { NpcQuestIntent } from './types'

interface KnowledgeTurn {
    state: NpcAiActorState
    actor: GameCharacter
    room: GameRoom
    knowledge: Pick<CharacterKnowledge, 'retrieve' | 'deep'>
    companions: Pick<CompanionService, 'isModelControlOwner'>
    current: () => boolean
    clock: () => number
}

/** Both lookup ports are bound to this exact living identity and control generation. */
export function npcKnowledgeInformation(
    turn: KnowledgeTurn
): Pick<
    TurnInformation,
    | 'current'
    | 'lookup'
    | 'search'
    | 'scope'
    | 'attemptPersuasion'
    | 'cityStatus'
    | 'personalQuests'
> {
    const { state, actor, room, knowledge } = turn
    const { current, guarded } = lookupAuthority(turn)
    const { dialogue, mind } = state
    const query = dialogue?.text ?? state.task?.request ?? ''
    const attemptPersuasion = prepareSavvaPersuasion(
        room,
        state,
        actor,
        current,
        turn.clock()
    )
    return {
        current,
        personalQuests: (intent) =>
            privateQuestContext(turn, dialogue, current, intent),
        cityStatus: () => cityStatusFor(room, actor, turn.clock()) ?? null,
        ...(attemptPersuasion === undefined ? {} : { attemptPersuasion }),
        scope: () => characterKnowledgeScope(actor, false),
        search: (searchQuery) =>
            guarded(async () => {
                const result = await knowledge.retrieve(
                    actor,
                    room.navigationFor(actor),
                    mind,
                    searchQuery
                )
                return audienceSearch(state, result)
            }),
        lookup: (personId) =>
            guarded(async () => {
                const result = await knowledge.deep(mind, personId, query)
                return result.status === 'found' &&
                    personId === privatePartner(state)
                    ? {
                          ...result,
                          contracts: projectContracts(
                              room.social.conversation(
                                  actor.id,
                                  personId,
                                  turn.clock()
                              ),
                              query
                          ),
                      }
                    : result
            }),
    }
}

function lookupAuthority(turn: KnowledgeTurn) {
    const { state, actor, room } = turn
    const mind = state.mind
    const retirementRevision = mind.retirementRevision
    const generation = state.generation
    const token = state.token
    const leaseCurrent = () =>
        state.config.mode === 'dialogue_only' ||
        (token !== undefined &&
            turn.companions.isModelControlOwner(actor, token, turn.clock()))
    const current = () =>
        turn.current() &&
        state.generation === generation &&
        state.actor === actor &&
        state.mind === mind &&
        mind.retirementRevision === retirementRevision &&
        state.token === token &&
        room.getCharacter(actor.id) === actor &&
        npcAiActorAvailable(actor) &&
        leaseCurrent()
    const guarded = async <T>(lookup: () => Promise<T>): Promise<T> => {
        if (!current()) {
            throw new Error('NPC information authority changed')
        }
        const result = await lookup()
        if (!current()) {
            throw new Error('NPC information authority changed')
        }
        return result
    }
    return { current, guarded }
}

function audienceSearch(
    state: NpcAiActorState,
    result: import('./characterKnowledge').KnowledgeResult
) {
    const allowed = audienceFilter(state)
    const visible = new Set(
        state.mind
            .activeEntries()
            .filter(allowed)
            .map((entry) => entry.id)
    )
    return {
        ...result,
        memories: result.memories.filter(({ id }) => visible.has(id)),
    }
}

function privateQuestContext(
    turn: KnowledgeTurn,
    dialogue: NpcAiActorState['dialogue'],
    current: () => boolean,
    intent: NpcQuestIntent | undefined
) {
    const { state, room, actor } = turn
    if (
        !current() ||
        dialogue === undefined ||
        state.dialogue !== dialogue ||
        dialogue.system === true ||
        dialogue.conversationId === undefined ||
        (dialogue.nearby === 'broadcast' &&
            (state.config.role !== 'city_coordinator' ||
                state.config.mode === 'dialogue_only')) ||
        !(privatePartner(state) === dialogue.senderId
            ? room.social.npcSpeech.turns.available(
                  actor,
                  dialogue,
                  turn.clock()
              )
            : room.social.npcSpeech.turns.privatizeReply(
                  actor,
                  dialogue,
                  turn.clock(),
                  intent
              ))
    ) {
        throw new NpcReplyRejected('command_unavailable')
    }
    // refreshContext will now project the exact speaker's private data.
    return { personalQuests: true as const }
}
