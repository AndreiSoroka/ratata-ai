import { abilityNoticeLines } from './abilityNoticeText'
import { adventureNoticeLines } from './adventureNoticeText'
import { authoredStoryLines } from './authoredStoryText'
import { combatNoticeLines } from './combatNoticeText'
import { containerNoticeLines } from './containerNoticeText'
import { craftOrderNoticeLines } from './craftOrderNoticeText'
import { exchangeNoticeLines } from './exchangeNoticeText'
import { farmSupplyNoticeLines } from './farmSupplyNoticeText'
import { gameplayNoticeLines } from './gameplayNoticeText'
import { guildNoticeLines } from './guildNoticeText'
import {
    type AuthoredPhrase,
    DISCLOSED_AUTHORED_TEXT_KEY,
    type GameLocale,
    type LocalizedMessage,
} from './locales'
import { npcQuestText } from './npcQuestText'
import { ovenNoticeLines } from './ovenNoticeText'
import { partyNoticeLines } from './partyNoticeText'
import { resourceNoticeLines } from './resourceNoticeText'
import { scenarioNoticeLines } from './scenarioNoticeText'
import { tradeNoticeLines } from './tradeNoticeText'
import { workshopNoticeLines } from './workshopNoticeText'
import { worldSignMessages } from './worldSignText'

const lines = {
    ...abilityNoticeLines,
    ...combatNoticeLines,
    ...containerNoticeLines,
    ...craftOrderNoticeLines,
    ...guildNoticeLines,
    ...exchangeNoticeLines,
    ...farmSupplyNoticeLines,
    ...gameplayNoticeLines,
    ...ovenNoticeLines,
    ...partyNoticeLines,
    ...scenarioNoticeLines,
    ...tradeNoticeLines,
    ...workshopNoticeLines,
    'cartography.noNewKnowledge': [
        'Нестор уже знает всё, что нанесено на этот лист.',
        'Nestor already knows everything on this sheet.',
    ],
    'cartography.mapMissing': [
        'Этот лист больше недоступен.',
        'That sheet is no longer available.',
    ],
    'error.nameTaken': [
        'Это имя уже занято. Сгенерируйте другое или введите своё',
        'This name is taken. Generate another one or enter your own.',
    ],
    'error.resumeInvalid': [
        'Сохранённый вход в эту жизнь больше недоступен.',
        'This character can no longer be resumed using the saved login.',
    ],
    'error.resumeBusy': [
        'Персонаж ещё подключён в другой вкладке.',
        'This character is still connected in another tab.',
    ],
    'error.invalidMessage': [
        'Игровая команда недействительна.',
        'The game command is invalid.',
    ],
    'error.debugCharacterUnavailable': [
        'Этого персонажа можно создать только на полигоне.',
        'You can create this character only at the Proving Grounds.',
    ],
    'error.archetypeMismatch': [
        'У персонажа с этим именем другой вид. Для нового персонажа выберите другое имя.',
        'The character with this name is a different species. Choose another name for a new character.',
    ],
    'error.notJoined': [
        'Сначала войди в игру.',
        'Join the game before sending commands.',
    ],
    ...authoredStoryLines,
    ...resourceNoticeLines,
    ...adventureNoticeLines,
} as const

export type AuthoredTextKey = keyof typeof lines
type Params = LocalizedMessage['params']

export function authoredMessage(
    key: AuthoredTextKey,
    params?: Params
): LocalizedMessage {
    return {
        key: `authored.${key}`,
        ...(params === undefined ? {} : { params }),
    }
}

export function authoredRussian(key: AuthoredTextKey, params?: Params): string {
    return formatAuthoredText(authoredMessage(key, params), 'ru')
}

export function authoredPhrase(
    key: AuthoredTextKey,
    params?: Params,
    messageParams?: LocalizedMessage['messageParams']
): AuthoredPhrase {
    const textMessage = authoredMessage(key, params)
    if (messageParams !== undefined) {
        textMessage.messageParams = messageParams
    }
    return {
        text: formatAuthoredText(textMessage, 'ru'),
        textMessage,
    }
}

const pairs = {
    ...worldSignMessages,
    ...npcQuestText,
    ...Object.fromEntries(
        Object.entries(lines).map(([key, entry]) => [`authored.${key}`, entry])
    ),
}

export const authoredMessages = {
    ru: Object.fromEntries(
        Object.entries(pairs).map(([key, pair]) => [key, pair[0]])
    ),
    en: Object.fromEntries(
        Object.entries(pairs).map(([key, pair]) => [key, pair[1]])
    ),
}

/** Text for server-side speech and pre-existing tools that consume resolved prose. */
export function formatAuthoredText(
    message: LocalizedMessage,
    locale: GameLocale,
    fallback = ''
): string {
    if (message.key === DISCLOSED_AUTHORED_TEXT_KEY) {
        return String(
            message.params?.[locale === 'ru' ? 'original' : 'text'] ?? fallback
        )
    }
    const template = authoredMessages[locale][message.key]
    if (typeof template !== 'string') {
        return fallback
    }
    const text = template.replace(/\{(\w+)\}/gu, (source, name: string) => {
        const nested = message.messageParams?.[name]
        const value = String(message.params?.[name] ?? source)
        return nested === undefined
            ? value
            : formatAuthoredText(nested, locale, value)
    })
    return [
        text,
        ...(message.following ?? []).map((part) =>
            formatAuthoredText(part, locale)
        ),
    ].join(' ')
}
