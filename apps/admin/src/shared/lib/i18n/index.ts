import {
    type AdminApiErrorCode,
    type GameLocale,
    getWorldLocationDefinition,
    isGameLocale as isAdminLocale,
    npcDisplayName,
    worldLocationEnglishName,
} from '@my-game-ratata/contracts'
import { readonly } from 'vue'
import { createI18n } from 'vue-i18n'

import { clientErrors, serverErrors } from './errorMessages'
import * as sharedMessages from './messages'

type MessagePair = readonly [english: string, russian: string]
type MessageGroup = Record<string, MessagePair>
type MessageParams = Record<string, string | number>
const defaultLocale: GameLocale = 'en'
const preferenceKey = 'ratata.admin.locale'

export const adminLocales = ['en', 'ru'] as const
export const adminLocaleNames = { en: 'English', ru: 'Русский' } as const

const groups = { ...sharedMessages, error: clientErrors }
type AdminMessages = typeof groups
export type AdminMessageKey = {
    [
        Group in keyof AdminMessages
    ]: `${Group}.${keyof AdminMessages[Group] & string}`
}[keyof AdminMessages]

function localeGroup(locale: GameLocale, group: MessageGroup) {
    const position = locale === 'en' ? 0 : 1
    return Object.fromEntries(
        Object.entries(group).map(([key, pair]) => [key, pair[position]])
    )
}

function catalog(locale: GameLocale) {
    return Object.fromEntries(
        Object.entries(groups).map(([key, group]) => [
            key,
            localeGroup(locale, group),
        ])
    )
}

function russianPlural(
    choice: number,
    choicesLength: number,
    originalRule?: (value: number, length: number) => number
): number {
    if (choicesLength !== 3) {
        return originalRule?.(choice, choicesLength) ?? Number(choice !== 1)
    }
    const units = Math.abs(choice) % 10
    const tens = Math.abs(choice) % 100
    if (units === 1 && tens !== 11) return 0
    if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) return 1
    return 2
}

export const adminI18n = createI18n({
    legacy: false,
    locale: defaultLocale,
    fallbackLocale: false,
    messages: { en: catalog('en'), ru: catalog('ru') },
    pluralRules: { ru: russianPlural },
})

const composer = adminI18n.global
export const adminLocale = readonly(composer.locale)

function translate(
    key: string,
    params?: MessageParams | number,
    plural?: number
): string {
    if (typeof params === 'number') return composer.t(key, params)
    if (params === undefined) return composer.t(key)
    return plural === undefined
        ? composer.t(key, params)
        : composer.t(key, params, plural)
}

export function tAdmin(
    key: AdminMessageKey,
    params?: MessageParams | number,
    plural?: number
): string {
    return translate(key, params, plural)
}

export function adminServerErrorText(
    code: string | undefined
): string | undefined {
    if (code === undefined || !Object.hasOwn(serverErrors, code))
        return undefined
    return tAdmin(`error.${code as AdminApiErrorCode}`)
}

export function adminIncidentLabel(kind: string): string {
    if (!Object.hasOwn(sharedMessages.incident, kind)) return kind
    return tAdmin(`incident.${kind as keyof typeof sharedMessages.incident}`)
}

export function createAdminTranslator<const Group extends MessageGroup>(
    namespace: string,
    group: Group
) {
    for (const locale of adminLocales) {
        composer.mergeLocaleMessage(locale, {
            [namespace]: localeGroup(locale, group),
        })
    }
    return (
        key: keyof Group & string,
        params?: MessageParams | number,
        plural?: number
    ): string =>
        Object.hasOwn(group, key)
            ? translate(`${namespace}.${key}`, params, plural)
            : key
}

export { isAdminLocale }

function applyLocale(locale: GameLocale) {
    composer.locale.value = locale
    if (typeof document === 'undefined') return
    document.documentElement.lang = locale
    document.title = `Ratata · ${tAdmin('shell.advancedSettings')}`
}

export function initializeAdminLocale() {
    let locale = defaultLocale
    try {
        const saved = window.localStorage.getItem(preferenceKey)
        if (isAdminLocale(saved)) locale = saved
    } catch {
        // The browser may disable access to preferences.
    }
    applyLocale(locale)
}

export function setAdminLocale(locale: GameLocale) {
    applyLocale(locale)
    try {
        window.localStorage.setItem(preferenceKey, locale)
    } catch {
        // The choice can still be changed for the current page.
    }
}

export function formatAdminNumber(
    value: number,
    options?: Intl.NumberFormatOptions
) {
    return new Intl.NumberFormat(
        adminLocale.value,
        options ?? { maximumFractionDigits: 2 }
    ).format(value)
}

export function formatAdminTime(at: number) {
    return new Intl.DateTimeFormat(adminLocale.value, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    }).format(at)
}

export function adminNpcName(id: string, fallback = id) {
    return npcDisplayName(id, adminLocale.value) ?? fallback
}

export function adminLocationName(id: string, fallback = id) {
    return adminLocale.value === 'en'
        ? worldLocationEnglishName(id, fallback)
        : (getWorldLocationDefinition(id)?.name ?? fallback)
}
