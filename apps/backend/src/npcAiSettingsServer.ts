import { isIP } from 'node:net'

import {
    isWorldEmptyMode,
    type WorldEmptyMode,
} from '@my-game-ratata/contracts'

import type { NpcAiProviderControl } from './ai/providerControl'
import { isNpcAiProviderName } from './ai/providerSelection'
import {
    advancedSettingsHtml,
    advancedSettingsStyle,
    npcAiSettingsScript,
} from './npcAiSettingsPage'
import { ipv4Address } from './worldAdmin'
import { readAdminPayload } from './worldAdminPayload'
import { worldModeSettingsScript } from './worldModeSettingsPage'

type Environment = Record<string, string | undefined>
type ProviderControl = Pick<NpcAiProviderControl, 'view' | 'update' | 'recheck'>

interface WorldModeControl {
    readMode(): WorldEmptyMode
    writeMode(mode: WorldEmptyMode): void
}

interface SettingsControls {
    worldMode: WorldModeControl
    npcAi?: ProviderControl | undefined
}

const loopbackHostnames = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const maxBodyBytes = 4 * 1024
const scriptType = 'text/javascript; charset=utf-8'

export interface NpcAiSettingsAddress {
    hostname: string
    port: number
    /** True only when the host opted into serving beyond loopback. */
    shared: boolean
}

export function npcAiSettingsAddress(env: Environment): NpcAiSettingsAddress {
    const port = Number(env['GAME_AI_SETTINGS_PORT'] ?? 3002)
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new Error('Invalid GAME_AI_SETTINGS_PORT')
    }
    const hostname = env['GAME_AI_SETTINGS_HOST'] ?? '127.0.0.1'
    if (hostname.trim() === '') {
        throw new Error('Invalid GAME_AI_SETTINGS_HOST')
    }
    return { hostname, port, shared: !loopbackHostnames.has(hostname) }
}

/**
 * World mode requires direct loopback access even when NPC AI settings are shared.
 */
export function createNpcAiSettingsHandler(
    controls: SettingsControls,
    address: Pick<NpcAiSettingsAddress, 'port' | 'shared'>
): (request: Request, peer?: string) => Promise<Response> {
    const worldAuthorities = new Set(
        ['localhost', '127.0.0.1', '[::1]'].flatMap((hostname) =>
            address.port === 80
                ? [hostname, `${hostname}:80`]
                : [`${hostname}:${String(address.port)}`]
        )
    )
    return async (request, peer) => {
        const host = request.headers.get('host') ?? ''
        if (!address.shared && !loopbackHostnames.has(hostnameOf(host))) {
            return json(
                { error: 'Settings are available only on localhost' },
                403
            )
        }
        const url = new URL(request.url)
        const worldAccess = () =>
            worldAuthorities.has(host) &&
            url.origin === new URL(`http://${host}`).origin &&
            directLoopback(request.headers, peer)
        if (url.pathname === '/api/world-mode') {
            return worldAccess() && sameRequestOrigin(request, url.origin)
                ? handleWorldMode(controls.worldMode, request)
                : json(
                      {
                          error: 'World settings are available only on localhost',
                      },
                      403
                  )
        }

        const route = `${request.method} ${url.pathname}`
        switch (route) {
            case 'GET /':
                return asset(
                    advancedSettingsHtml({
                        worldMode: worldAccess(),
                        npcAi: controls.npcAi !== undefined,
                    }),
                    'text/html; charset=utf-8'
                )
            case 'GET /settings.css':
                return asset(advancedSettingsStyle, 'text/css; charset=utf-8')
            case 'GET /world-mode.js':
                return worldAccess()
                    ? asset(worldModeSettingsScript, scriptType)
                    : json({ error: 'Not found' }, 404)
            default:
                return handleProvider(controls.npcAi, route, request, host)
        }
    }
}

async function handleWorldMode(
    control: WorldModeControl,
    request: Request
): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'PUT') {
        return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, PUT' })
    }
    try {
        if (request.method === 'PUT') {
            const body = await readAdminPayload(request)
            if (
                body === undefined ||
                Object.keys(body).length !== 1 ||
                !isWorldEmptyMode(body['mode'])
            ) {
                return json({ error: 'Invalid world mode' }, 400)
            }
            control.writeMode(body['mode'])
        }
        return json({ mode: control.readMode() })
    } catch {
        return json({ error: 'World settings unavailable' }, 500)
    }
}

async function writeProvider(
    control: ProviderControl,
    route: string,
    request: Request
): Promise<Response> {
    let body: Record<string, unknown>
    try {
        body = await readJson(request)
    } catch {
        return json({ error: 'Invalid request' }, 400)
    }
    if (route === 'POST /api/check') {
        const name = body['provider']
        return isNpcAiProviderName(name)
            ? json(control.recheck(name))
            : json({ error: 'Unknown provider' }, 400)
    }
    try {
        return json(await control.update(body['selection']))
    } catch (error) {
        const message =
            error instanceof Error ? error.message : 'Invalid selection'
        return json({ error: message }, 400)
    }
}

function handleProvider(
    control: ProviderControl | undefined,
    route: string,
    request: Request,
    host: string
): Response | Promise<Response> {
    if (control === undefined) {
        return json({ error: 'Not found' }, 404)
    }
    switch (route) {
        case 'GET /settings.js':
            return asset(npcAiSettingsScript, scriptType)
        case 'GET /api/state':
            return json(control.view())
        case 'PUT /api/selection':
        case 'POST /api/check':
            if (
                request.headers.get('content-type')?.split(';')[0] !==
                    'application/json' ||
                !sameRequestOrigin(request, `http://${host}`)
            ) {
                return json({ error: 'Cross-site request rejected' }, 403)
            }
            return writeProvider(control, route, request)
        default:
            return json({ error: 'Not found' }, 404)
    }
}

export function openNpcAiSettings(
    controls: SettingsControls,
    env: Environment
): { url: URL; stop: () => void; shared: boolean } {
    const address = npcAiSettingsAddress(env)
    const handler = createNpcAiSettingsHandler(controls, address)
    const server = Bun.serve({
        hostname: address.hostname,
        port: address.port,
        fetch: (request, server) =>
            handler(request, server.requestIP(request)?.address),
    })
    return {
        url: server.url,
        shared: address.shared,
        stop: () => void server.stop(true),
    }
}

function directLoopback(headers: Headers, peer: string | undefined): boolean {
    const address = ipv4Address(peer)
    if (
        address !== '::1' &&
        (address === undefined ||
            isIP(address) !== 4 ||
            !address.startsWith('127.'))
    ) {
        return false
    }
    for (const header of headers.keys()) {
        if (header === 'forwarded' || header.startsWith('x-forwarded-')) {
            return false
        }
    }
    return true
}

function sameRequestOrigin(request: Request, expectedOrigin: string): boolean {
    const site = request.headers.get('sec-fetch-site')
    if (site !== null && site !== 'same-origin') {
        return false
    }
    const origin = request.headers.get('origin')
    return origin === null || origin === expectedOrigin
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
    const text = await request.text()
    if (Buffer.byteLength(text) > maxBodyBytes) {
        throw new Error('Body too large')
    }
    const value: unknown = JSON.parse(text)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Expected an object')
    }
    return value as Record<string, unknown>
}

function hostnameOf(host: string): string {
    if (host.startsWith('[')) {
        return host.slice(0, host.indexOf(']') + 1)
    }
    return host.split(':')[0] ?? ''
}

const securityHeaders = {
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
}

function asset(body: string, type: string): Response {
    return new Response(body, {
        headers: { ...securityHeaders, 'Content-Type': type },
    })
}

function json(
    value: unknown,
    status = 200,
    headers: Record<string, string> = {}
): Response {
    return Response.json(value, {
        status,
        headers: { ...securityHeaders, ...headers },
    })
}
