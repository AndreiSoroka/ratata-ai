import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import type { NpcHeardSpeech } from './roomNpcConversations'
import type {
    KnownSocialIncident,
    NpcRelationshipSignal,
} from './socialHistoryTypes'
import { claimContextualInsult } from './societySpeechScenes'

const praiseCooldownMs = 120_000
const apologyWindowMs = 60_000

export function canClassifyRelationshipSpeech(event: NpcHeardSpeech): boolean {
    return (
        event.conversationId !== undefined &&
        event.ambiguous !== true &&
        event.legacy !== true &&
        event.system !== true &&
        event.socialReaction === undefined &&
        (event.nearby === 'addressed' ||
            (event.nearby === undefined && event.channel === 'whisper')) &&
        !/[«»“”„"]|(?:^|\s)['‘].+?['’](?=\s|[.!?,]|$)/u.test(event.text)
    )
}

/** A delivered line may affect only its exact NPC and player, never a witness. */
export function recordContextualRelationship(
    room: GameRoom,
    npc: GameCharacter,
    event: NpcHeardSpeech,
    signal: NpcRelationshipSignal
): void {
    const speaker = room.getCharacter(event.senderId)
    if (
        !canClassifyRelationshipSpeech(event) ||
        speaker?.controllerKind !== 'network_player' ||
        npc.soul.controlSource === 'human' ||
        room.getCharacter(npc.id) !== npc ||
        npc.locationId !== event.locationId ||
        speaker.locationId !== event.locationId
    ) {
        return
    }
    const history = room.social.society.history
    const id = `speech:${event.id}:${npc.id}`
    const incidents = history
        .knownIncidents(npc.id, undefined, speaker.id)
        .filter(
            (entry) =>
                entry.firsthand &&
                entry.targetId === npc.id &&
                entry.actorId === speaker.id
        )
    if (
        incidents.some((entry) => entry.incidentId === id) ||
        !acceptsSignal(npc, event, signal, id, incidents)
    ) {
        return
    }

    history.record(
        {
            id,
            kind: signal === 'insult' ? 'contextual_insult' : signal,
            at: event.at,
            actorId: speaker.id,
            targetId: npc.id,
            locationId: event.locationId,
            visibility: 'participants',
            severity: 1,
        },
        [npc.id]
    )
}

function acceptsSignal(
    npc: GameCharacter,
    event: NpcHeardSpeech,
    signal: NpcRelationshipSignal,
    id: string,
    incidents: KnownSocialIncident[]
): boolean {
    switch (signal) {
        case 'insult':
            return claimContextualInsult(npc, event, id)
        case 'praise':
            return !incidents.some(
                ({ kind, at }) =>
                    kind === 'praise' && event.at - at < praiseCooldownMs
            )
        case 'apology':
            return canAcceptApology(incidents, event.at)
    }
}

function canAcceptApology(
    incidents: KnownSocialIncident[],
    at: number
): boolean {
    const insult = incidents.find(
        ({ kind }) => kind === 'insult' || kind === 'contextual_insult'
    )
    return (
        insult !== undefined &&
        at >= insult.at &&
        at - insult.at <= apologyWindowMs &&
        !incidents.some(
            (entry) => entry.kind === 'apology' && entry.at >= insult.at
        )
    )
}
