import type { GameLocale } from '@my-game-ratata/contracts'

import type { NpcAiCoordinator } from '../ai/coordinator'
import type { GameCharacter } from './character'
import type { CivicIssue } from './cityCivicOffers'
import type { GameRoom } from './room'
import type { NpcHeardSpeech } from './roomNpcConversations'
import { attributeNpcSpeech, createSpeechEvent } from './speechReceipts'

const calmCityClaims = [
    /в (?:городе|новогороде) (?:(?:пока|сейчас|вроде бы) )?(?:вс[её] )?(?:спокойно|в порядке|без происшествий)/giu,
    /(?:вс[её] спокойно|без происшествий) в (?:городе|новогороде)/giu,
    /(?:the city|novogorod|the town) (?:is|has been) (?:(?:still|currently|pretty) )?(?:quiet|calm|peaceful)/giu,
    /(?:everything is (?:fine|all right|quiet|calm)|nothing (?:unusual|to report)) in (?:the city|novogorod|the town)/giu,
]

export function currentCityStatusSpeech(
    room: GameRoom,
    actor: GameCharacter,
    draft: string,
    locale: GameLocale,
    now: number
): string {
    if (!calmCityClaims.some((claim) => draft.search(claim) >= 0)) {
        return draft
    }
    const { cities } = room.adventureForWorkers()
    if (cities.definition(actor.locationId)?.issuerId !== actor.id) {
        return draft
    }
    const recent = cities.recentResidentStarvations(actor.locationId, now)
    const issue = room.social.citySafety.issue(actor, now, locale)
    const correction =
        recent.length > 0
            ? starvationSpeech(recent, locale)
            : issue === undefined
              ? undefined
              : issueSpeech(issue, locale)
    if (correction === undefined) {
        return draft
    }
    return calmCityClaims.reduce(
        (line, claim) =>
            line.replace(claim, (match: string, offset: number) => {
                const prefix =
                    line
                        .slice(0, offset)
                        .split(/[.!?;:—]/u)
                        .at(-1) ?? ''
                const rest = line.slice(offset + match.length).trimStart()
                if (rest.startsWith('?') || qualifiedCityClaim(prefix)) {
                    return match
                }
                return match.startsWith(
                    match.charAt(0).toLocaleUpperCase(locale)
                )
                    ? correction
                    : correction.charAt(0).toLocaleLowerCase(locale) +
                          correction.slice(1)
            }),
        draft
    )
}

/** An attributed, conditional or doubtful statement is not a report of current conditions. */
function qualifiedCityClaim(prefix: string): boolean {
    return /(?:\b(?:whether|if|said|thought|not sure|don['’]t think|wonders?)|(?:^|\s)(?:если|ли|сказал\p{L}*|думал\p{L}*|сомневаюсь|не (?:думаю|знаю|уверен\p{L}*)))\s*,?\s*(?:(?:that|что|будто)\s+)?$/iu.test(
        prefix
    )
}

function starvationSpeech(
    recent: ReadonlyArray<{ name: string }>,
    locale: GameLocale
): string {
    const names = recent
        .slice(-3)
        .map(({ name }) => name)
        .join(', ')
    return locale === 'ru'
        ? `В городе недавно были смерти от голода (${names})`
        : `Residents recently died of hunger in the city (${names})`
}

function issueSpeech(issue: CivicIssue, locale: GameLocale): string {
    switch (issue.kind) {
        case 'food':
            return locale === 'ru'
                ? 'На складе нет еды для голодных жителей'
                : 'The warehouse has no food for hungry residents'
        case 'threat':
            return threatSightingSpeech(issue.place, locale)
        case 'worker':
            return locale === 'ru'
                ? `${issue.workerName} обратился за помощью`
                : `${issue.workerName} has asked for help`
    }
}

export function replyToCitySafety(
    room: GameRoom,
    ai: NpcAiCoordinator | undefined,
    actor: GameCharacter,
    npc: GameCharacter,
    event: NpcHeardSpeech,
    source: 'say' | 'whisper' | 'panel'
): boolean {
    const locale = event.language ?? room.localeFor(actor.id)
    const safety = room.social.citySafety
    const reply = safety.heard(actor, npc, event, locale)
    if (reply === undefined) {
        return false
    }
    if (safety.guard.reporting(npc)) {
        ai?.cancelActor(npc.id, event.at)
    }
    return room.social.npcSpeech.turns.publishReply(
        npc,
        actor,
        source,
        reply,
        event.at,
        locale
    )
}

export function sayToListener(
    room: Pick<GameRoom, 'publishEvents'>,
    speaker: GameCharacter,
    listener: GameCharacter,
    text: string,
    language: GameLocale = 'ru'
): void {
    room.publishEvents([
        attributeNpcSpeech(
            {
                ...createSpeechEvent(speaker, text),
                channel: 'say',
                language,
            },
            listener.id
        ),
    ])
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
