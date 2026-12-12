import {
    DEFAULT_WORLD_EMPTY_MODE,
    type WorldEmptyMode,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import {
    createNpcAiSettingsHandler,
    npcAiSettingsAddress,
} from '../src/npcAiSettingsServer'

const origin = 'http://127.0.0.1:3912'
const authority = '127.0.0.1:3912'
const address = npcAiSettingsAddress({ GAME_AI_SETTINGS_PORT: '3912' })

function request({
    method = 'GET',
    url = origin,
    host = authority,
    headers = {},
    body,
}: {
    method?: string
    url?: string
    host?: string
    headers?: Record<string, string>
    body?: string
} = {}): Request {
    return new Request(`${url}/api/world-mode`, {
        method,
        headers: {
            host,
            ...(body === undefined
                ? {}
                : { 'content-type': 'application/json' }),
            ...headers,
        },
        ...(body === undefined ? {} : { body }),
    })
}

it('serves and saves the authoritative mode even without NPC AI', async () => {
    const world = fixtureWorldMode()
    const handle = createNpcAiSettingsHandler(world, address)
    const page = await handle(
        new Request(origin, { headers: { host: authority } }),
        '127.0.0.1'
    )
    expect(page.status).toBe(302)
    expect(page.headers.get('location')).toBe('http://127.0.0.1:4174/')
    for (const path of ['/settings.js', '/api/state']) {
        const response = await handle(
            new Request(`${origin}${path}`, {
                headers: { host: authority },
            }),
            '127.0.0.1'
        )
        expect(response.status).toBe(404)
    }

    const initial = await handle(request(), '127.1.2.3')
    expect(initial.status).toBe(200)
    expect(initial.headers.get('cache-control')).toBe('no-store')
    expect(initial.headers.get('content-security-policy')).toContain(
        "default-src 'none'"
    )
    expect(await initial.json()).toEqual({ mode: DEFAULT_WORLD_EMPTY_MODE })

    const mode = 'paused_when_empty'
    const saved = await handle(
        request({
            method: 'PUT',
            body: JSON.stringify({ mode }),
            headers: { origin, 'sec-fetch-site': 'same-origin' },
        }),
        '::ffff:127.0.0.1'
    )
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ mode })
    expect(world.worldMode.readMode()).toBe(mode)
    const ipv6Origin = 'http://[::1]:3912'
    const reloaded = await handle(
        request({ url: ipv6Origin, host: '[::1]:3912' }),
        '::1'
    )
    expect(await reloaded.json()).toEqual({ mode })
})

it('keeps the existing provider page available on shared bindings without exposing world mode', async () => {
    const view = () => ({
        world: 'ready' as const,
        providers: [],
        assignments: [],
    })
    const control = {
        view,
        update: () => Promise.resolve(view()),
        recheck: view,
    }
    const world = fixtureWorldMode()
    const handle = createNpcAiSettingsHandler(
        { ...world, npcAi: control },
        { ...address, shared: true }
    )
    const sharedHost = '192.168.10.3:3912'
    const sharedOrigin = `http://${sharedHost}`
    const peer = '192.168.10.4'
    const page = await handle(
        new Request(sharedOrigin, { headers: { host: sharedHost } }),
        peer
    )
    expect(page.status).toBe(302)
    expect(page.headers.get('location')).toBe('http://192.168.10.3:4174/')
    const capabilities = await handle(
        new Request(`${sharedOrigin}/api/capabilities`, {
            headers: { host: sharedHost, origin: 'http://192.168.10.3:4174' },
        }),
        peer
    )
    expect(await capabilities.json()).toMatchObject({
        local: false,
        providers: true,
    })
    const worldScript = await handle(
        new Request(`${sharedOrigin}/world-mode.js`, {
            headers: { host: sharedHost },
        }),
        peer
    )
    expect(worldScript.status).toBe(404)
    const providers = await handle(
        new Request(`${sharedOrigin}/api/state`, {
            headers: { host: sharedHost },
        }),
        peer
    )
    expect(providers.status).toBe(200)
    expect(
        (await handle(request({ host: sharedHost, url: sharedOrigin }), peer))
            .status
    ).toBe(403)
    expect((await handle(request(), peer)).status).toBe(403)
    expect((await handle(request(), '127.0.0.1')).status).toBe(200)
})

it('rejects missing peers, foreign authorities, proxy headers and cross-origin requests before touching the world', async () => {
    const world = fixtureWorldMode()
    const handle = createNpcAiSettingsHandler(world, {
        ...address,
        shared: true,
    })
    const cases: Array<[Request, string | undefined]> = [
        [request(), undefined],
        [request(), '128.0.0.1'],
        [request({ host: 'localhost:3912' }), '127.0.0.1'],
        [
            request({
                url: 'http://127.0.0.1:3913',
                host: '127.0.0.1:3913',
            }),
            '127.0.0.1',
        ],
        [request({ headers: { forwarded: 'for=127.0.0.1' } }), '127.0.0.1'],
        [request({ headers: { 'x-forwarded-proto': 'http' } }), '127.0.0.1'],
        [request({ headers: { origin: 'null' } }), '127.0.0.1'],
        [
            request({
                method: 'OPTIONS',
                headers: { origin: 'http://localhost:3912' },
            }),
            '127.0.0.1',
        ],
        [request({ headers: { 'sec-fetch-site': 'same-site' } }), '127.0.0.1'],
        [request({ method: 'PUT', body: '{"mode":"always"}' }), '192.168.10.4'],
    ]
    for (const [incoming, peer] of cases) {
        expect((await handle(incoming, peer)).status).toBe(403)
    }
    expect(world.worldMode.readMode()).toBe(DEFAULT_WORLD_EMPTY_MODE)
})

it('rejects unsupported methods and invalid writes without applying the mode', async () => {
    const world = fixtureWorldMode()
    const handle = createNpcAiSettingsHandler(world, address)
    const wrongMethod = await handle(request({ method: 'POST' }), '127.0.0.1')
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('allow')).toBe('GET, PUT')
    expect(await wrongMethod.json()).toEqual({
        code: 'method_not_allowed',
        error: 'Method not allowed',
    })

    const invalid = [
        request({ method: 'PUT', body: '{' }),
        request({ method: 'PUT', body: '[]' }),
        request({ method: 'PUT', body: '{"mode":"unknown"}' }),
        request({ method: 'PUT', body: '{"mode":"always","extra":true}' }),
        request({
            method: 'PUT',
            body: ' '.repeat(1024) + '{"mode":"always"}',
        }),
        request({
            method: 'PUT',
            body: '{"mode":"always"}',
            headers: { 'content-type': 'text/plain' },
        }),
    ]
    for (const incoming of invalid) {
        const response = await handle(incoming, '127.0.0.1')
        expect(response.status).toBe(400)
        expect(await response.json()).toEqual({
            code: 'invalid_world_mode',
            error: 'Invalid world mode',
        })
    }
    expect(world.worldMode.readMode()).toBe(DEFAULT_WORLD_EMPTY_MODE)
})

it('returns a generic server error when the world cannot apply a valid request', async () => {
    const handle = createNpcAiSettingsHandler(
        {
            worldMode: {
                ...fixtureWorldMode().worldMode,
                writeMode: () => {
                    throw new Error('internal detail')
                },
            },
        },
        address
    )
    const failure = await handle(
        request({ method: 'PUT', body: '{"mode":"always"}' }),
        '127.0.0.1'
    )
    expect(failure.status).toBe(500)
    expect(await failure.text()).not.toContain('internal detail')
})

function fixtureWorldMode() {
    let mode: WorldEmptyMode = DEFAULT_WORLD_EMPTY_MODE
    return {
        worldMode: {
            readMode: () => mode,
            writeMode: (next: WorldEmptyMode) => {
                mode = next
            },
        },
    }
}
