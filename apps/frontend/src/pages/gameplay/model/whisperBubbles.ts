import type {
    CharacterSnapshot,
    GameLocale,
    HeardPrivateSpeech,
    LocalizedMessage,
    SpeechTranslation,
    WorkerActivitySnapshot,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { chatDuration } from '../../../game/runtime/chatInput'

export interface BubbleSpeech {
    id: string
    receipt: string | number
    text: string
    until: number
    language?: GameLocale | undefined
    textMessage?: LocalizedMessage
    translation?: SpeechTranslation | undefined
    workerActivity?: WorkerActivitySnapshot
    whisper?: true
}

export function incomingWhisperBubble(
    message: HeardPrivateSpeech,
    received: Set<string>,
    world: WorldSnapshot
): BubbleSpeech | undefined {
    const { id, senderId, partnerId, text, at, translation } = message
    if (senderId !== partnerId || received.has(id)) return
    received.add(id)
    if (received.size > 256) received.delete(received.values().next().value!)

    const remaining = chatDuration(text) - Math.max(0, world.serverTime - at)
    const speaker = world.characters.find((actor) => actor.id === senderId)
    if (remaining <= 0 || !isNpcSpeaker(speaker)) return
    return {
        id: senderId,
        receipt: id,
        text,
        until: Date.now() + remaining,
        language: message.language,
        translation,
        whisper: true,
        ...(message.textMessage === undefined ? {} : { textMessage: message.textMessage }),
    }
}

function isNpcSpeaker(speaker: CharacterSnapshot | undefined): boolean {
    return (
        speaker?.alive === true &&
        speaker.controllerKind !== 'network_player' &&
        speaker.soul?.controlSource !== 'human'
    )
}
