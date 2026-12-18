import type { GameEventPayload, GameLocale } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import { attributeNpcSpeech, createSpeechEvent } from './speechReceipts'

// Unlike a private audience, this delivery filter keeps local warnings audible to NPCs.
const announcementRecipients = new WeakMap<
    GameEventPayload,
    ReadonlySet<string>
>()

export function announcementAudience<Socket>(
    event: GameEventPayload,
    sockets: Iterable<Socket>,
    connections: ReadonlyMap<Socket, string | undefined>
): Iterable<Socket> {
    const audience = announcementRecipients.get(event)
    if (audience === undefined) {
        return sockets
    }
    return [...sockets].filter((socket) =>
        audience.has(connections.get(socket) ?? '')
    )
}

export function sayToListener(
    room: Pick<GameRoom, 'publishEvents'>,
    speaker: GameCharacter,
    listener: GameCharacter,
    text: string,
    language: GameLocale = 'ru',
    recipients?: ReadonlySet<string>
): void {
    const event = attributeNpcSpeech(
        {
            ...createSpeechEvent(speaker, text),
            channel: 'say',
            language,
        },
        listener.id
    )
    if (recipients !== undefined) {
        announcementRecipients.set(event, recipients)
    }
    room.publishEvents([event])
}

export function threatSightingSpeech(
    place: string | undefined,
    locale: GameLocale
): string {
    if (place === undefined) {
        return locale === 'ru'
            ? 'Стража видела скелета в городе'
            : 'The guard saw a skeleton in town'
    }
    return locale === 'ru'
        ? `Стража видела скелета. Ориентир — ${place}`
        : `The guard saw a skeleton near ${place}`
}
