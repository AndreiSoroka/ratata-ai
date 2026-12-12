import { afterEach, expect, it, vi } from 'vitest'

import {
    adminIncidentLabel,
    adminLocale,
    createAdminTranslator,
    formatAdminNumber,
    initializeAdminLocale,
    setAdminLocale,
    tAdmin,
} from './index'

const preferenceKey = 'ratata.admin.locale'

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem(preferenceKey)
    initializeAdminLocale()
})

it('defaults to English and restores an explicit Russian preference', () => {
    localStorage.setItem(preferenceKey, 'fr')
    initializeAdminLocale()
    expect(tAdmin('shell.world')).toBe('World overview')
    expect(document.documentElement.lang).toBe('en')
    expect(document.title).toBe('Ratata · Advanced settings')

    setAdminLocale('ru')
    expect(localStorage.getItem(preferenceKey)).toBe('ru')
    initializeAdminLocale()
    expect(adminLocale.value).toBe('ru')
    expect(tAdmin('shell.world')).toBe('Обзор мира')
    expect(document.documentElement.lang).toBe('ru')
})

it('switches languages for the session when preferences are unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('Storage blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('Storage blocked', 'SecurityError')
    })
    initializeAdminLocale()
    expect(adminLocale.value).toBe('en')
    setAdminLocale('ru')
    expect(adminLocale.value).toBe('ru')
})

it('reacts to locale changes for plural forms and formatted numbers', () => {
    const t = createAdminTranslator('localizationTest', {
        turns: ['{n} turn | {n} turns', '{n} ход | {n} хода | {n} ходов'],
    })
    expect(t('turns', 1)).toBe('1 turn')
    expect(t('turns', 2)).toBe('2 turns')
    expect(formatAdminNumber(12.5)).toBe('12.5')
    expect(adminIncidentLabel('honest_exchange')).toBe('Honest exchange')
    setAdminLocale('ru')
    expect(t('turns', 1)).toBe('1 ход')
    expect(t('turns', 2)).toBe('2 хода')
    expect(t('turns', 5)).toBe('5 ходов')
    expect(t('turns', 11)).toBe('11 ходов')
    expect(t('turns', 21)).toBe('21 ход')
    expect(formatAdminNumber(12.5)).toBe('12,5')
    expect(adminIncidentLabel('honest_exchange')).toBe('Честный обмен')
    expect(adminIncidentLabel('unknown_kind')).toBe('unknown_kind')
    expect(t('new_kind' as 'turns')).toBe('new_kind')
})
