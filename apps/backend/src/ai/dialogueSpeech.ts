import type { GameCharacter } from '../game/character'
import type { CompanionService } from '../game/companions'
import { recordContextualRelationship } from '../game/contextualNpcRelationships'
import type { QuestClarify } from '../game/questDialogue'
import type { GameRoom } from '../game/room'
import type { NpcRelationshipSignal } from '../game/socialHistoryTypes'
import { canHearSpeech } from '../game/socialSpeech'
import { createSpeechEvent } from '../game/speechReceipts'
import { recordAdminSpeech } from './adminTurnResults'
import type { NpcAiDiagnostics } from './diagnostics'
import { replySpeech, speechRadius } from './dialogueResult'
import { attributeNpcSpeech } from './memorySpeechAttribution'
import { hasBroadcastQuestAccess } from './questLookup'
import { reportNpcRequestStatus } from './requestStatus'
import type { NpcAiActorState } from './runtimeState'
import type { NpcAiEvent, NpcAiReply } from './types'

type Heard = Extract<NpcAiEvent, { kind: 'message' }>
interface DialogueDeliveryOptions {
    questClarification?: QuestClarify
    offerHerbalism: boolean
    sell: boolean
    relationshipSignal: NpcRelationshipSignal | null | undefined
}

export function publishNpcReplySpeech(
    room: GameRoom,
    companions: CompanionService,
    diagnostics: NpcAiDiagnostics,
    state: NpcAiActorState,
    actor: GameCharacter,
    event: Heard,
    reply: NpcAiReply,
    now: number
): void {
    const text = replySpeech(reply)
    const service = reply.offerService
    const signal = reply.relationshipSignal
    if (
        text === null &&
        signal != null &&
        room.social.npcSpeech.turns.available(actor, event, now)
    ) {
        recordContextualRelationship(room, actor, event, signal)
    }
    if (text !== null) {
        speakNpcDialogue(
            room,
            companions,
            diagnostics,
            state,
            event,
            text,
            now,
            deliveryOptions(reply)
        )
    } else if (
        reply.decision !== null ||
        reply.companionOrder != null ||
        service != null
    ) {
        room.social.npcSpeech.turns.reply(actor, event, '', now)
    } else {
        room.social.npcSpeech.fail(event)
    }
    if (service != null && service !== 'herbalism' && service !== 'sell') {
        room.social.npcSpeech.offerService(actor, event.senderId, service, now)
    }
}

function deliveryOptions(reply: NpcAiReply): DialogueDeliveryOptions {
    return {
        ...(reply.decision?.type === 'quest_clarify'
            ? { questClarification: reply.decision }
            : {}),
        offerHerbalism: reply.offerService === 'herbalism',
        sell: reply.offerService === 'sell',
        relationshipSignal: reply.relationshipSignal,
    }
}

export function speakNpcDialogue(
    room: GameRoom,
    companions: CompanionService,
    diagnostics: NpcAiDiagnostics,
    state: NpcAiActorState,
    event: Heard,
    text: string,
    now: number,
    options?: DialogueDeliveryOptions
): void {
    const actor = state.actor
    if (
        actor !== undefined &&
        handledByDialogueTurn(room, actor, event, text, now, options)
    ) {
        return
    }
    const target = room.getCharacter(event.senderId)
    if (
        actor === undefined ||
        target === undefined ||
        !canHearSpeech(
            target,
            actor,
            room.navigationFor(actor),
            now,
            speechRadius(event)
        )
    ) {
        reportNpcRequestStatus(
            room,
            diagnostics,
            state,
            'undelivered',
            now,
            'Собеседник вне слышимости; реплика не отправлена.',
            event
        )
        return
    }
    const language = event.language ?? room.localeFor(target.id)
    let delivered = true
    if (event.legacy === true && state.config.mode !== 'dialogue_only') {
        const result = companions.decide(
            actor,
            { type: 'speak', text, targetId: target.id },
            room,
            now,
            state.token
        )
        room.publishEvents(
            result.events.map((speech) =>
                speech.kind === 'chat'
                    ? attributeNpcSpeech({ ...speech, language }, target.id)
                    : speech
            )
        )
        delivered = result.accepted
    } else if (event.channel === 'whisper' || event.legacy === true) {
        delivered = room.social.whispers.send(actor, target, text, now, {
            language,
            keepOriginalForRecipient: true,
        })
    } else {
        room.publishEvents([
            attributeNpcSpeech(
                { ...createSpeechEvent(actor, text.slice(0, 400)), language },
                target.id
            ),
        ])
    }
    recordDeliveredDialogue(room, actor, event, text, delivered, now, options)
}

function handledByDialogueTurn(
    room: GameRoom,
    actor: GameCharacter,
    event: Heard,
    text: string,
    now: number,
    options?: DialogueDeliveryOptions
): boolean {
    if (room.social.society.warnings.suppressModelReply(actor, event, now)) {
        return true
    }
    if (event.conversationId === undefined) {
        return false
    }
    const delivered = room.social.npcSpeech.turns.reply(
        actor,
        event,
        text,
        now,
        options?.offerHerbalism
    )
    recordDeliveredDialogue(room, actor, event, text, delivered, now, options)
    if (delivered && options?.sell === true) {
        room.social.merchantVisits.begin(actor, event, now)
    }
    if (delivered && options?.relationshipSignal != null) {
        recordContextualRelationship(
            room,
            actor,
            event,
            options.relationshipSignal
        )
    }
    return true
}

function recordDeliveredDialogue(
    room: GameRoom,
    actor: GameCharacter,
    event: Heard,
    text: string,
    delivered: boolean,
    now: number,
    options?: DialogueDeliveryOptions
): void {
    recordAdminSpeech(actor, delivered)
    if (delivered) {
        room.social.society.warnings.settle(actor, event)
        room.social.recordExchangeInquiry(actor, event, text)
        if (
            (event.ambiguous !== true || hasBroadcastQuestAccess(event)) &&
            event.system !== true
        ) {
            room.social.questDialogue.delivered(
                actor,
                event.senderId,
                options?.questClarification,
                now
            )
        }
    }
}
