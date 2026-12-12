import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    gameI18n,
    gameLocale,
    initializeGameLocale,
    itemName,
    setGameLocale,
    tGame,
    tLocalized,
} from './index'

afterEach(() => {
    setGameLocale('ru')
    localStorage.removeItem('ratata.locale')
})

describe('game locale', () => {
    it.each([null, 'fr'])('defaults to English for stored preference %s', (preference) => {
        if (preference === null) {
            localStorage.removeItem('ratata.locale')
        } else {
            localStorage.setItem('ratata.locale', preference)
        }

        initializeGameLocale()
        expect(gameLocale.value).toBe('en')
        expect(document.documentElement.lang).toBe('en')
        expect(document.title).toBe('Ratata — Lands of Novogorod')
        expect(itemName('food')).toBe('Apple')
    })

    it('defaults to English when browser storage is blocked', () => {
        const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new DOMException('Access denied', 'SecurityError')
        })
        try {
            initializeGameLocale()
            expect(gameLocale.value).toBe('en')
            expect(document.documentElement.lang).toBe('en')
        } finally {
            getItem.mockRestore()
        }
    })

    it.each([
        { locale: 'ru', title: 'Ratata — Земли Новогорода', apple: 'Яблоко' },
        { locale: 'en', title: 'Ratata — Lands of Novogorod', apple: 'Apple' },
    ] as const)(
        'restores $locale and updates the document and catalogs live',
        ({ locale, title, apple }) => {
            setGameLocale(locale)
            expect(document.documentElement.lang).toBe(locale)
            expect(document.title).toBe(title)
            expect(itemName('food')).toBe(apple)

            gameI18n.global.locale.value = locale === 'ru' ? 'en' : 'ru'
            initializeGameLocale()
            expect(gameLocale.value).toBe(locale)
            expect(itemName('food')).toBe(apple)
        }
    )

    it('selects the three Russian plural forms and the two English forms', () => {
        expect(tGame('game.join.locations', 21)).toBe('21 локация')
        expect(tGame('game.join.locations', 23)).toBe('23 локации')
        expect(tGame('game.join.locations', 11)).toBe('11 локаций')
        setGameLocale('en')
        expect(tGame('game.join.locations', 1)).toBe('1 location')
        expect(tGame('game.join.locations', 2)).toBe('2 locations')
    })

    it('compiles every translation with parameters and pairs both locales by key', () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            const composer = gameI18n.global
            const russian = leafMessages(composer.getLocaleMessage('ru'))
            const english = leafMessages(composer.getLocaleMessage('en'))
            expect([...english.keys()].sort()).toEqual([...russian.keys()].sort())
            for (const [key, original] of russian) {
                const translated = english.get(key)!
                const names = interpolationNames(original)
                expect({ key, parameters: interpolationNames(translated) }).toEqual({
                    key,
                    parameters: names,
                })
                const params = Object.fromEntries(names.map((name) => [name, 2]))
                for (const locale of ['ru', 'en'] as const) {
                    const result = composer.t(key, params, { locale })
                    expect(result).not.toBe(key)
                    expect(result.trim()).not.toBe('')
                }
            }
            expect(errors.mock.calls).toEqual([])
        } finally {
            errors.mockRestore()
        }
    })

    it('formats nested item references and ordered sentences in the selected locale', () => {
        const message = {
            key: 'authored.resource.itemReceived',
            params: { quantity: 1 },
            messageParams: { item: { key: 'game.item.brushwood' } },
            following: [{ key: 'authored.resource.stumpRemains' }],
        }
        expect(tLocalized(message)).toBe('Хворост +1. Остался пень.')
        setGameLocale('en')
        expect(tLocalized(message)).toBe('Brushwood +1. A stump remains.')
    })

    it('keeps unknown descriptors out of the player’s text and records their key', () => {
        const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
            setGameLocale('en')
            expect(tLocalized({ key: 'authored.unknownExample' }, 'Русский текст')).toBe(
                'Text unavailable'
            )
            expect(warning).toHaveBeenCalledWith(
                'Unknown game translation key',
                'authored.unknownExample'
            )
        } finally {
            warning.mockRestore()
        }
    })
})

function leafMessages(value: object, prefix = '', result = new Map<string, string>()) {
    for (const [key, entry] of Object.entries(value)) {
        const path = prefix ? `${prefix}.${key}` : key
        if (typeof entry === 'string') result.set(path, entry)
        else if (entry !== null && typeof entry === 'object')
            leafMessages(entry as object, path, result)
    }
    return result
}

function interpolationNames(text: string): string[] {
    return [
        ...new Set([...text.matchAll(/\{([a-z][a-z0-9_]*)\}/giu)].map((match) => match[1]!)),
    ].sort()
}
