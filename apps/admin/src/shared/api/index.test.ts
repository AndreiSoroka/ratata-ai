import { afterEach, expect, it, vi } from 'vitest'

import { initializeAdminLocale, setAdminLocale } from '@/shared/lib/i18n'

import { errorText, request } from './index'

afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.removeItem('ratata.admin.locale')
    initializeAdminLocale()
})

async function failure(body: object, status: number) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json(body, { status }))
    )
    return request('/api/world-mode').catch((reason: unknown) => reason)
}

it('localizes a known error code again after switching locale', async () => {
    const problem = await failure(
        { code: 'invalid_world_mode', error: 'Invalid mode' },
        400
    )
    expect(errorText(problem)).toBe('Choose a valid world mode.')
    setAdminLocale('ru')
    expect(errorText(problem)).toBe('Выберите допустимый режим мира.')
})

it('preserves useful text for legacy and unknown codes and localizes the empty fallback', async () => {
    const legacy = await failure({ error: 'Legacy message' }, 400)
    const unknown = await failure(
        { code: 'future_code', error: 'Future message' },
        503
    )
    const fallback = await failure({ code: 'future_code' }, 503)
    expect(errorText(legacy)).toBe('Legacy message')
    expect(errorText(unknown)).toBe('Future message')
    expect(errorText(fallback)).toBe('Wait for the world to start.')
    setAdminLocale('ru')
    expect(errorText(unknown)).toBe('Future message')
    expect(errorText(fallback)).toBe('Мир ещё не готов. Дождитесь запуска.')
})
