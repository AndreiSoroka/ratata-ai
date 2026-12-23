import {
    characterArchetypes,
    heroClasses,
    isGameLocale,
    isPlayerResumeToken,
    type JoinClientMessage,
} from '@my-game-ratata/contracts'

import type { ParseResult } from './messages'

export function parseAbandonLife(record: Record<string, unknown>): ParseResult {
    return Object.keys(record).length === 1
        ? { message: { type: 'abandon_life' } }
        : { error: 'Abandon life does not accept a target or owner' }
}

export function parseLocale(record: Record<string, unknown>): ParseResult {
    const locale = record['locale']
    return isGameLocale(locale) && Object.keys(record).length === 2
        ? { message: { type: 'set_locale', locale } }
        : { error: 'Unsupported game language' }
}

export function parseJoin(record: Record<string, unknown>): ParseResult {
    if (Object.hasOwn(record, 'creatureType')) {
        return { error: 'Creature type is assigned by the server' }
    }
    const nickname = record['nickname']

    if (typeof nickname !== 'string' || nickname.trim().length === 0) {
        return { error: 'Nickname is required' }
    }
    const archetype = characterArchetypes.find(
        (candidate) => candidate === record['archetype']
    )
    if (record['archetype'] !== undefined && archetype === undefined) {
        return { error: 'Unknown character archetype' }
    }
    const parsed = parseJoinOptions(record)
    if ('error' in parsed) {
        return parsed
    }
    const resume = parseResumeOptions(record)
    if ('error' in resume) {
        return resume
    }
    return {
        message: {
            nickname: nickname.trim().normalize('NFC').slice(0, 24),
            type: 'join',
            ...(archetype === undefined ? {} : { archetype }),
            ...parsed.options,
            ...resume.options,
        },
    }
}

function parseJoinOptions(
    record: Record<string, unknown>
): { options: Partial<JoinClientMessage> } | { error: string } {
    const createOnly = record['createOnly']
    if (createOnly !== undefined && typeof createOnly !== 'boolean') {
        return { error: 'join.createOnly must be a boolean' }
    }

    const locale = record['locale']
    if (locale !== undefined && !isGameLocale(locale)) {
        return { error: 'Unsupported game language' }
    }

    const heroClass = heroClasses.find(
        (candidate) => candidate === record['heroClass']
    )
    if (record['heroClass'] !== undefined && heroClass === undefined) {
        return { error: 'Unknown hero class' }
    }
    return {
        options: {
            ...(createOnly === undefined ? {} : { createOnly }),
            ...(heroClass === undefined ? {} : { heroClass }),
            ...(locale === undefined ? {} : { locale }),
        },
    }
}

function parseResumeOptions(record: Record<string, unknown>):
    | {
          options: Pick<
              JoinClientMessage,
              'requestResumeToken' | 'resumeToken' | 'connectionToken'
          >
      }
    | { error: string } {
    const requestResumeToken = record['requestResumeToken']
    if (
        requestResumeToken !== undefined &&
        typeof requestResumeToken !== 'boolean'
    ) {
        return { error: 'join.requestResumeToken must be a boolean' }
    }
    const resumeToken = record['resumeToken']
    if (resumeToken !== undefined && !isPlayerResumeToken(resumeToken)) {
        return { error: 'Invalid player resume token format' }
    }
    const connectionToken = record['connectionToken']
    if (
        connectionToken !== undefined &&
        (!isPlayerResumeToken(connectionToken) ||
            resumeToken === undefined ||
            record['createOnly'] === true)
    ) {
        return { error: 'Invalid connection token' }
    }
    return {
        options: {
            ...(connectionToken === undefined ? {} : { connectionToken }),
            ...(requestResumeToken === undefined ? {} : { requestResumeToken }),
            ...(resumeToken === undefined ? {} : { resumeToken }),
        },
    }
}
