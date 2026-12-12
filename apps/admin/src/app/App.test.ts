import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'

import { characterHref, matrixHref, parseRoute } from '@/shared/config'
import { initializeAdminLocale, setAdminLocale } from '@/shared/lib/i18n'

import App from './App.vue'

afterEach(() => {
    window.history.replaceState(null, '', '/')
    localStorage.removeItem('ratata.admin.locale')
    initializeAdminLocale()
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

it('round trips only encoded identifiers and valid character sections', () => {
    expect(
        parseRoute(
            characterHref('a/#?', 'memory', { person: 'a&b', turn: 'i=j' })
        )
    ).toMatchObject({
        page: 'characters',
        section: 'memory',
        actorId: 'a/#?',
        person: 'a&b',
        turn: 'i=j',
    })
    expect(parseRoute(matrixHref('Капля', 'b&d'))).toMatchObject({
        from: 'Капля',
        to: 'b&d',
    })
    expect(parseRoute('#/characters/%ff/constructor')).toMatchObject({
        actorId: '',
        section: 'overview',
    })
})

it('shows only provider settings for shared visitors, even when opening a debug URL', async () => {
    window.history.replaceState(null, '', '#/characters/guest/turns')
    const calls: string[] = []
    const provider = {
        name: 'codex',
        label: 'Codex CLI',
        status: { state: 'ready' },
        active: true,
        choice: { enabled: true, model: 'original', reasoningEffort: 'config' },
        models: ['original'],
        efforts: ['config', 'low'],
    }
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: URL, init: RequestInit) => {
            calls.push(url.pathname)
            expect(init.credentials).toBe('omit')
            return Response.json(
                url.pathname === '/api/capabilities'
                    ? {
                          local: false,
                          providers: true,
                          profile: 'standard',
                          world: 'ready',
                      }
                    : {
                          world: 'ready',
                          providers: [provider],
                          assignments: [
                              {
                                  actorId: 'npc',
                                  role: 'advisor',
                                  provider: 'codex',
                              },
                          ],
                      }
            )
        })
    )
    const app = mount(App)
    try {
        await flushPromises()
        expect(app.get('nav').text()).toBe('AI settings')
        expect(app.find('table a').exists()).toBe(false)
        const field = app.get<HTMLInputElement>('input[name="codex.model"]')
        await field.setValue('draft')
        await app.get('select[aria-label="Interface language"]').setValue('ru')
        expect(app.get('nav').text()).toBe('Настройки ИИ')
        expect(document.documentElement.lang).toBe('ru')
        expect(document.title).toBe('Ratata · Дополнительные настройки')
        expect(localStorage.getItem('ratata.admin.locale')).toBe('ru')
        expect(window.location.hash).toBe('#/characters/guest/turns')
        expect(field.element.value).toBe('draft')
        await app.get('header button:last-child').trigger('click')
        await flushPromises()
        expect(field.element.value).toBe('draft')
        expect(calls).toEqual([
            '/api/capabilities',
            '/api/state',
            '/api/capabilities',
            '/api/state',
        ])
        await app.get('form').trigger('submit')
        await flushPromises()
        expect(calls.at(-1)).toBe('/api/selection')
        expect(app.text()).toContain('Сохранено')
    } finally {
        app.unmount()
    }
})

it('pauses polling, performs manual refresh and discards late profile responses on navigation', async () => {
    setAdminLocale('ru')
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const calls: string[] = []
    let deliver!: (response: Response) => void
    const delayed = new Promise<Response>((resolve) => {
        deliver = resolve
    })
    const fixture = (name: string) => ({
        id: name,
        name,
        mode: 'scripted',
        role: null,
        controlSource: 'script',
        locationName: 'Город',
        locationId: 'town',
        at: 1,
        alive: true,
        vitals: {
            health: { current: 64, max: 100 },
            energy: { current: 0, max: 70 },
            mana: { current: 0, max: 0 },
            satiety: null,
        },
    })
    window.history.replaceState(null, '', '#/characters/a/overview')
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: URL) => {
            calls.push(url.pathname + url.search)
            if (url.pathname === '/api/capabilities')
                return Response.json({
                    local: true,
                    providers: false,
                    profile: 'debug',
                    world: 'ready',
                })
            if (url.pathname === '/api/debug/recording')
                return Response.json({
                    recording: false,
                    count: 0,
                    bytes: 0,
                    maxBytes: 1,
                    maxPerActor: 50,
                })
            if (url.searchParams.get('actorId') === 'a') return delayed
            if (url.searchParams.get('actorId') === 'b')
                return Response.json(fixture('second'))
            return Response.json({ actors: [fixture('a'), fixture('b')] })
        })
    )
    const app = mount(App)
    try {
        await flushPromises()
        await app.get('button[aria-pressed]').trigger('click')
        const count = calls.length
        await vi.advanceTimersByTimeAsync(8000)
        expect(calls).toHaveLength(count)
        await app.get('header button:last-child').trigger('click')
        await flushPromises()
        expect(calls.length).toBeGreaterThan(count)
        window.history.replaceState(null, '', '#/characters/b/overview')
        window.dispatchEvent(new HashChangeEvent('hashchange'))
        await flushPromises()
        expect(app.get('article h2').text()).toBe('second')
        expect(app.get('[aria-label="Ресурсы NPC"]').text()).toContain(
            '64 / 100'
        )
        expect(app.get('[aria-label="Ресурсы NPC"]').text()).toContain('0 / 70')
        expect(app.get('[aria-label="Ресурсы NPC"]').text()).toContain(
            'Не применяется'
        )
        deliver(Response.json(fixture('stale')))
        await flushPromises()
        expect(app.get('article h2').text()).toBe('second')
        expect(app.get('article').text()).toContain(
            'нет собственного модельного контроллера'
        )
    } finally {
        app.unmount()
    }
    expect(vi.getTimerCount()).toBe(0)
})
