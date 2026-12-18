import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import { citySummaryFor } from './cityStatus'
import { replySpeech } from './dialogueResult'
import type { NpcReplyProblem } from './turnInformation'
import type { NpcAiReply } from './types'

const calmCityClaims = [
    /в (?:городе|новогороде) (?:(?:пока|сейчас|вроде бы) )?(?:вс[её] )?(?:спокойно|в порядке|без происшествий)/giu,
    /(?:вс[её] спокойно|без происшествий) в (?:городе|новогороде)/giu,
    /(?:the city|novogorod|the town) (?:is|has been) (?:(?:still|currently|pretty) )?(?:quiet|calm|peaceful)/giu,
    /(?:everything is (?:fine|all right|quiet|calm)|nothing (?:unusual|to report)) in (?:the city|novogorod|the town)/giu,
]

export function assertsCalmCity(text: string): boolean {
    const line = text.replace(/«[^»]*»|“[^”]*”|„[^“]*“|"[^"]*"/gu, ' ')
    return calmCityClaims.some((claim) =>
        [...line.matchAll(claim)].some((match) => {
            const prefix =
                line
                    .slice(0, match.index)
                    .split(/[.!?;:—]/u)
                    .at(-1) ?? ''
            const rest = line.slice(match.index + match[0].length).trimStart()
            return !rest.startsWith('?') && !qualifiedCityClaim(prefix)
        })
    )
}

/** An attributed, conditional or doubtful statement is not a report of current conditions. */
function qualifiedCityClaim(prefix: string): boolean {
    return /(?:\b(?:whether|if|said|thought|not sure|don['’]t think|wonders?)|(?:^|\s)(?:если|ли|сказал\p{L}*|думал\p{L}*|сомневаюсь|не (?:думаю|знаю|уверен\p{L}*)))\s*,?\s*(?:(?:that|что|будто)\s+)?$/iu.test(
        prefix
    )
}

export function citySpeechProblem(
    room: GameRoom,
    actor: GameCharacter,
    reply: NpcAiReply,
    now: number
): NpcReplyProblem | undefined {
    const speech = replySpeech(reply)
    if (speech === null || !assertsCalmCity(speech)) {
        return undefined
    }
    const summary = citySummaryFor(room, actor, now)
    if (
        summary === undefined ||
        (summary.foodLevel === 'sufficient' &&
            summary.hungryResidents === 0 &&
            summary.recentStarvations === 0 &&
            summary.guardSightings === 0 &&
            summary.workerRequests === 0)
    ) {
        return undefined
    }
    return {
        code: 'command_unavailable',
        reason: {
            code: 'city_status_conflict',
            detail:
                'Your claim that the city is calm conflicts with cityStory.summary. Speak in your own words from these current facts: ' +
                JSON.stringify(summary),
        },
    }
}
