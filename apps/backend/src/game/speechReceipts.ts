import type { GameEventPayload } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'

const serials = new WeakMap<GameCharacter, number>()
const addressedSpeech = new WeakMap<
    GameEventPayload,
    { partnerId: string; replyToMessageId: string | undefined }
>()
const dialogueSpeech = new WeakSet<GameEventPayload>()
const ambientConversationSpeech = new WeakSet<GameEventPayload>()

/** Server-only attribution preserves the ordinary public audience. */
export function attributeNpcSpeech(
    event: GameEventPayload,
    partnerId: string,
    replyToMessageId?: string
): GameEventPayload {
    addressedSpeech.set(event, { partnerId, replyToMessageId })
    return event
}

export function addressedSpeechPartner(
    event: GameEventPayload
): string | undefined {
    return npcReplyRecipient(event) ?? event.targetId
}

export function npcReplyRecipient(event: GameEventPayload): string | undefined {
    return addressedSpeech.get(event)?.partnerId
}

export function npcReplyToMessage(event: GameEventPayload): string | undefined {
    return addressedSpeech.get(event)?.replyToMessageId
}

export function nextSpeechId(speaker: GameCharacter): number {
    const receipt = (serials.get(speaker) ?? 0) + 1
    serials.set(speaker, receipt)
    return receipt
}

export function createSpeechEvent(
    speaker: GameCharacter,
    text: string,
    audience: Pick<GameEventPayload, 'audienceIds' | 'targetId'> = {}
): GameEventPayload & { speechId: number } {
    return {
        kind: 'chat',
        actorId: speaker.id,
        text,
        speechId: nextSpeechId(speaker),
        ...audience,
    }
}

export function createDialogueSpeechEvent(
    speaker: GameCharacter,
    listener: GameCharacter,
    text: string
): GameEventPayload & { speechId: number } {
    const event = createSpeechEvent(speaker, text, {
        targetId: listener.id,
        audienceIds: [listener.id],
    })
    dialogueSpeech.add(event)
    return event
}

export function createAmbientConversationSpeech(
    speaker: GameCharacter,
    partner: GameCharacter,
    text: string
): GameEventPayload & { speechId: number } {
    const event = createSpeechEvent(speaker, text)
    event.channel = 'say'
    ambientConversationSpeech.add(event)
    attributeNpcSpeech(event, partner.id)
    return event
}

export function isAmbientConversationSpeech(event: GameEventPayload): boolean {
    return ambientConversationSpeech.has(event)
}

export function isDialogueSpeech(event: GameEventPayload): boolean {
    return dialogueSpeech.has(event)
}

/** Stamping once also preserves the receipt when an already resolved event is replayed. */
export function stampSpeechEvent(
    event: GameEventPayload,
    speaker: GameCharacter | undefined
): void {
    if (
        event.kind === 'chat' &&
        event.speechId === undefined &&
        speaker !== undefined
    ) {
        event.speechId = nextSpeechId(speaker)
    }
}
