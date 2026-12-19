import {
    type GameLocale,
    PUBLIC_SPEECH_RADIUS,
} from '@my-game-ratata/contracts'

import type { NpcQuestIntent } from '../ai/types'
import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { herbalismOffer } from './herbalismDialogue'
import type { NpcConversationSource, PendingNpcReply } from './npcReplyQueue'
import { questBoardIssuerId } from './questBoardEntries'
import type { GameRoom } from './room'
import type { NpcHeardSpeech } from './roomNpcConversations'
import { canConverseWithNpc } from './socialSpeech'
import {
    attributeNpcSpeech,
    createDialogueSpeechEvent,
    createSpeechEvent,
} from './speechReceipts'
import type { WhisperService } from './whispers'

export const NPC_HUM = 'М-м-м-м-м…'

export function createNpcReplyRecipient(
    room: GameRoom,
    adventure: AdventureService
) {
    return (
        recipientId: string,
        turn: PendingNpcReply,
        npc: GameCharacter | undefined,
        now: number
    ): GameCharacter | undefined => {
        const recipient = room.getCharacter(recipientId)
        if (
            npc?.deathSequence !== turn.deathSequence ||
            npc.locationId !== turn.locationId ||
            recipient?.deathSequence !== turn.recipientDeathSequence ||
            (turn.source === 'panel' &&
                !availablePanel(adventure, recipientId, npc.id)) ||
            !canConverseWithNpc(
                recipient,
                npc,
                room.navigationFor(npc),
                now,
                turn.destination === 'say' ? PUBLIC_SPEECH_RADIUS : 48
            )
        ) {
            return undefined
        }
        return recipient
    }
}

function availablePanel(
    adventure: AdventureService,
    recipientId: string,
    npcId: string
): boolean {
    const dialogue = adventure.walletFor(recipientId).dialogue
    return dialogue?.npcId === npcId && herbalismOffer(dialogue) === undefined
}

interface ReplyDestination {
    room: GameRoom
    adventure: AdventureService
    whispers: WhisperService
}

export function createNpcReplyPublisher({
    room,
    adventure,
    whispers,
}: ReplyDestination) {
    return (
        npc: GameCharacter,
        recipient: GameCharacter,
        source: NpcConversationSource,
        text: string,
        now: number,
        language?: GameLocale,
        replyToMessageId?: string
    ): boolean => {
        const locale = language ?? room.localeFor(recipient.id)
        const line = text.trim().slice(0, 400)
        if (line === '') {
            return false
        }
        if (source === 'whisper' && line !== NPC_HUM) {
            const sent = whispers.send(npc, recipient, line, now, {
                language: locale,
                keepOriginalForRecipient: true,
            })
            return sent
        }
        const event =
            source === 'panel'
                ? createDialogueSpeechEvent(npc, recipient, line)
                : source === 'say'
                  ? createSpeechEvent(npc, line)
                  : createSpeechEvent(npc, line, {
                        targetId: recipient.id,
                        audienceIds: [recipient.id],
                    })
        if (source === 'say') {
            event.channel = 'say'
        }
        if (language !== undefined) {
            event.language = language
            attributeNpcSpeech(event, recipient.id, replyToMessageId)
        }
        const dialogue = adventure.walletFor(recipient.id).dialogue
        if (source === 'panel' && dialogue?.npcId === npc.id) {
            delete dialogue.initialView
            delete dialogue.initialMarketSide
            delete dialogue.textMessage
            dialogue.text = line
            dialogue.speechId = event.speechId
        }
        room.publishEvents([event])
        return true
    }
}

function acceptsQuestLookup(
    npc: GameCharacter,
    event: NpcHeardSpeech,
    intent: NpcQuestIntent | undefined
) {
    return (
        (event.nearby === 'addressed' && event.ambiguous !== true) ||
        (npc.id === questBoardIssuerId &&
            event.nearby === 'broadcast' &&
            event.questBroadcast === true &&
            intent !== undefined)
    )
}

export function redirectToWhisper(
    room: GameRoom,
    npc: GameCharacter,
    event: NpcHeardSpeech,
    turn: PendingNpcReply,
    now: number,
    intent?: NpcQuestIntent
): boolean {
    const recipient = room.getCharacter(event.senderId)
    if (
        turn.id !== event.conversationId ||
        !acceptsQuestLookup(npc, event, intent) ||
        event.channel !== 'say' ||
        event.system === true ||
        recipient?.controllerKind !== 'network_player' ||
        !room.social.whispers.available(npc, recipient, now)
    ) {
        return false
    }
    // This is the NPC's queued copy. The already heard question stays public.
    turn.destination = 'whisper'
    event.channel = 'whisper'
    if (intent !== undefined) {
        event.questIntent = intent
    }
    return true
}
