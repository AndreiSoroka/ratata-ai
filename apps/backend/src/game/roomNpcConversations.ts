import type { SpeechActivitySnapshot } from '@my-game-ratata/contracts'

import type { NpcAiEvent, NpcQuestIntent } from '../ai/types'
import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import {
    type NpcConversationSource,
    NpcReplyQueue,
    type PendingNpcReply,
    replyDue,
} from './npcReplyQueue'
import { scriptedResident } from './npcRoster'
import type { GameRoom } from './room'
import { RoomConversationDepartures } from './roomConversationDepartures'
import { offerHerbalismInConversation } from './roomHerbalism'
import {
    createNpcReplyPublisher,
    createNpcReplyRecipient,
    NPC_HUM,
    redirectToWhisper,
} from './roomNpcReplySpeech'
import type { WhisperService } from './whispers'

export type NpcHeardSpeech = Extract<NpcAiEvent, { kind: 'message' }>

/** Private turns stay exclusive; each public speaker can have one turn per NPC. */
export class RoomNpcConversations {
    public readonly departures: RoomConversationDepartures
    private readonly pending = new NpcReplyQueue()
    public readonly publishReply: ReturnType<typeof createNpcReplyPublisher>
    private readonly currentRecipient: ReturnType<
        typeof createNpcReplyRecipient
    >

    public constructor(
        private readonly room: GameRoom,
        adventure: AdventureService,
        whispers: WhisperService
    ) {
        this.departures = new RoomConversationDepartures(room)
        this.publishReply = createNpcReplyPublisher({
            room,
            adventure,
            whispers,
        })
        this.currentRecipient = createNpcReplyRecipient(room, adventure)
    }

    public enqueue(
        recipient: GameCharacter,
        npc: GameCharacter,
        event: NpcHeardSpeech,
        source: NpcConversationSource,
        useModel: boolean
    ): NpcHeardSpeech | undefined {
        if (
            this.room.social.society.warnings.isSettled(npc, event) ||
            (!useModel && !scriptedResident(npc.id))
        ) {
            return undefined
        }
        const wallNow = this.room.realNow()
        if (!this.pending.allowRequest(recipient.id, wallNow)) {
            return undefined
        }
        const performModel = useModel && !scriptedResident(npc.id)
        const turn = this.recordTurn(
            recipient,
            npc,
            event,
            source,
            wallNow,
            performModel
        )
        return performModel ? turn : undefined
    }

    public enqueueNearby(
        recipient: GameCharacter,
        npcs: GameCharacter[],
        event: NpcHeardSpeech
    ): Array<{ npc: GameCharacter; speech: NpcHeardSpeech }> {
        const eligible = npcs.filter(
            (npc) => !this.room.social.society.warnings.isSettled(npc, event)
        )
        const wallNow = this.room.realNow()
        if (
            eligible.length === 0 ||
            !this.pending.allowRequest(recipient.id, wallNow)
        ) {
            return []
        }
        return eligible.map((npc) => ({
            npc,
            speech: this.recordTurn(
                recipient,
                npc,
                event,
                'say',
                wallNow,
                true
            ),
        }))
    }

    private recordTurn(
        recipient: GameCharacter,
        npc: GameCharacter,
        event: NpcHeardSpeech,
        source: NpcConversationSource,
        wallNow: number,
        performModel: boolean
    ): NpcHeardSpeech {
        const previous = this.pending.get(recipient.id, source, npc.id)
        if (previous !== undefined) {
            const speaker = this.room.getCharacter(previous.actorId)
            if (
                previous.actorId !== npc.id ||
                this.currentRecipient(
                    recipient.id,
                    previous,
                    speaker,
                    event.at
                ) === undefined
            ) {
                this.discard(recipient.id, previous, speaker)
            }
        }
        const turn = this.pending.add(
            recipient,
            npc,
            source,
            event,
            wallNow,
            performModel
        )
        const heard = {
            ...event,
            conversationId: turn.id,
            replyDeadline: turn.deadline,
        }
        this.room.social.society.warnings.bindTurn(npc, heard)
        return heard
    }

    public close(
        actorId: string | undefined,
        source?: NpcConversationSource,
        keepTargetId?: string
    ): void {
        if (actorId === undefined) {
            return
        }
        for (const [recipientId, turn] of this.pending.entries()) {
            if (
                (actorId === recipientId || actorId === turn.actorId) &&
                (source === undefined ||
                    turn.source === source ||
                    turn.destination === source) &&
                turn.actorId !== keepTargetId
            ) {
                this.discard(
                    recipientId,
                    turn,
                    actorId === recipientId
                        ? this.room.getCharacter(turn.actorId)
                        : undefined
                )
            }
        }
    }

    public available(
        npc: GameCharacter,
        event: NpcHeardSpeech,
        now: number
    ): boolean {
        if (event.conversationId === undefined) {
            return true
        }
        const turn = this.pending.forMessage(event, npc.id)
        return (
            turn?.id === event.conversationId &&
            turn.actorId === npc.id &&
            turn.humAt === undefined &&
            turn.deadline > this.room.realNow() &&
            this.currentRecipient(event.senderId, turn, npc, now) !== undefined
        )
    }

    public privatizeReply(
        npc: GameCharacter,
        event: NpcHeardSpeech,
        now: number,
        intent?: NpcQuestIntent
    ): boolean {
        const turn = this.pending.get(event.senderId, 'say', npc.id)
        return (
            turn !== undefined &&
            this.available(npc, event, now) &&
            redirectToWhisper(this.room, npc, event, turn, now, intent)
        )
    }

    public fail(recipientId: string, id: string): void {
        this.pending.cancel(recipientId, id)
    }

    public reply(
        npc: GameCharacter,
        event: NpcHeardSpeech,
        text: string,
        now: number,
        offerHerbalism = false
    ): boolean {
        if (
            event.conversationId === undefined ||
            !this.available(npc, event, now)
        ) {
            return false
        }
        const turn = this.pending.forMessage(event, npc.id)
        const recipient = this.room.getCharacter(event.senderId)
        if (turn !== undefined && recipient !== undefined) {
            this.pending.remove(recipient.id, turn)
            if (text !== '') {
                const delivered = this.publishReply(
                    npc,
                    recipient,
                    turn.destination,
                    text,
                    now,
                    event.language ?? this.room.localeFor(recipient.id),
                    event.nearby === 'broadcast' ? event.id : undefined
                )
                if (delivered && offerHerbalism) {
                    offerHerbalismInConversation(this.room, npc, recipient, now)
                }
                return delivered
            }
        }
        return false
    }

    public hasPendingFor(npc: GameCharacter): boolean {
        return this.pending.hasActor(npc.id, this.room.realNow())
    }

    public activity(
        recipient: GameCharacter,
        now: number
    ): SpeechActivitySnapshot[] {
        const activities: SpeechActivitySnapshot[] = []
        for (const turn of this.pending.forRecipient(recipient.id)) {
            const npc = this.room.getCharacter(turn.actorId)
            if (
                this.currentRecipient(recipient.id, turn, npc, now) !==
                undefined
            ) {
                activities.push({
                    actorId: turn.actorId,
                    id: turn.id,
                    kind: turn.humAt === undefined ? 'thinking' : 'typing',
                })
            }
        }
        return activities
    }

    public advance(now: number): void {
        const wallNow = this.room.realNow()
        this.pending.expireRequests(wallNow)
        for (const [recipientId, turn] of this.pending.entries()) {
            const npc = this.room.getCharacter(turn.actorId)
            const recipient = this.currentRecipient(recipientId, turn, npc, now)
            if (npc === undefined || recipient === undefined) {
                this.discard(recipientId, turn, npc)
            } else if (replyDue(turn, now, wallNow)) {
                this.pending.remove(recipientId, turn)
                if (turn.humAt !== undefined && scriptedResident(npc.id)) {
                    this.publishReply(npc, recipient, turn.source, NPC_HUM, now)
                } else if (turn.request !== undefined) {
                    this.room.social.reportNpcRequestStatus(recipientId, {
                        id: turn.request.id,
                        npcId: npc.id,
                        request: turn.request.text,
                        state: 'failed',
                        at: now,
                        reason:
                            this.room.localeFor(recipientId) === 'ru'
                                ? 'Истекло время ожидания ответа.'
                                : 'Reply timed out.',
                    })
                }
            }
        }
    }

    private discard(
        recipientId: string,
        turn: PendingNpcReply,
        npc: GameCharacter | undefined
    ): void {
        this.pending.remove(recipientId, turn)
        if (npc?.alive === true && npc.deathSequence === turn.deathSequence) {
            this.departures.record(npc, {
                id: turn.id,
                npcId: npc.id,
                npcName: npc.nickname,
                listenerId: recipientId,
                listenerName: turn.recipientName,
                at: this.room.gameplayNow(),
            })
        }
    }
}
