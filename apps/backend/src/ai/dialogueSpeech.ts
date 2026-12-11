import type { GameCharacter } from '../game/character'
import { currentCityStatusSpeech } from '../game/citySafetySpeech'
import type { CompanionService } from '../game/companions'
import { recordContextualRelationship } from '../game/contextualNpcRelationships'
import type { GameRoom } from '../game/room'
import type { NpcRelationshipSignal } from '../game/socialHistoryTypes'
import { canHearSpeech } from '../game/socialSpeech'
import { createSpeechEvent } from '../game/speechReceipts'
import { recordAdminSpeech } from './adminTurnResults'
import type { NpcAiDiagnostics } from './diagnostics'
import { replySpeech, speechRadius } from './dialogueResult'
import { attributeNpcSpeech } from './memorySpeechAttribution'
import { reportNpcRequestStatus } from './requestStatus'
import type { NpcAiActorState } from './runtimeState'
import type { NpcAiEvent, NpcAiReply } from './types'

type Heard = Extract<NpcAiEvent, { kind: 'message' }>
interface DialogueDeliveryOptions {
    offerHerbalism: boolean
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
            {
                offerHerbalism: service === 'herbalism',
                relationshipSignal: signal,
            }
        )
    } else if (
        reply.decision !== null ||
        reply.companionOrder != null ||
        service != null
    ) {
        room.social.npcSpeech.turns.reply(actor, event, '', now)
    } else {
        room.social.npcSpeech.fail(event, now)
    }
    if (service != null && service !== 'herbalism') {
        room.social.npcSpeech.offerService(actor, event.senderId, service, now)
    }
}

export function speakNpcDialogue(
    room: GameRoom,
    companions: CompanionService,
    diagnostics: NpcAiDiagnostics,
    state: NpcAiActorState,
    event: Heard,
    draft: string,
    now: number,
    options?: DialogueDeliveryOptions
): void {
    const actor = state.actor
    if (
        actor !== undefined &&
        handledByDialogueTurn(room, actor, event, draft, now, options)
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
    const text = currentCityStatusSpeech(room, actor, draft, language, now)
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
        recordDeliveredDialogue(room, actor, event, text, result.accepted, now)
    } else if (event.channel === 'whisper' || event.legacy === true) {
        const heard = room.social.whispers.send(actor, target, text, now, {
            language,
            keepOriginalForRecipient: true,
        })
        recordDeliveredDialogue(room, actor, event, text, heard, now)
    } else {
        room.publishEvents([
            attributeNpcSpeech(
                { ...createSpeechEvent(actor, text.slice(0, 400)), language },
                target.id
            ),
        ])
        recordDeliveredDialogue(room, actor, event, text, true, now)
    }
}

function handledByDialogueTurn(
    room: GameRoom,
    actor: GameCharacter,
    event: Heard,
    text: string,
    now: number,
    options?: DialogueDeliveryOptions
): boolean {
    if (
        room.social.society.warnings.suppressModelReply(actor, event, text, now)
    ) {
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
    recordDeliveredDialogue(room, actor, event, text, delivered, now)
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
    now: number
): void {
    recordAdminSpeech(actor, delivered)
    if (delivered) {
        room.social.society.warnings.settle(actor, event, text)
        room.social.recordExchangeInquiry(actor, event, text)
        if (event.ambiguous !== true && event.system !== true) {
            room.social.deliveredQuestQuestion(
                actor,
                event.senderId,
                text.slice(0, 400),
                now
            )
        }
    }
}
