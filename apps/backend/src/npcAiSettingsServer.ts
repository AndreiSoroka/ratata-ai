import type { NpcAiProviderControl } from './ai/providerControl'
import { isNpcAiProviderName } from './ai/providerSelection'
import {
    npcAiSettingsHtml,
    npcAiSettingsScript,
    npcAiSettingsStyle,
} from './npcAiSettingsPage'

type Environment = Record<string, string | undefined>
type SettingsControl = Pick<NpcAiProviderControl, 'view' | 'update' | 'recheck'>

const loopbackHostnames = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const maxBodyBytes = 4 * 1024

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
 * The NPC AI settings page. On the default loopback binding it also rejects
 * foreign Host headers (DNS rebinding) and cross-site writes.
 */
export function createNpcAiSettingsHandler(
    control: SettingsControl,
    address: Pick<NpcAiSettingsAddress, 'shared'>
): (request: Request) => Promise<Response> {
    return async (request) => {
        const host = request.headers.get('host') ?? ''
        if (!address.shared && !loopbackHostnames.has(hostnameOf(host))) {
            return json(
                { error: 'Settings are available only on localhost' },
                403
            )
        }
        const route = `${request.method} ${new URL(request.url).pathname}`
        const page = pages.get(route)
        if (page !== undefined) {
            return asset(page.body, page.type)
        }
        if (route === 'GET /api/state') {
            return json(control.view())
        }
        if (route !== 'PUT /api/selection' && route !== 'POST /api/check') {
            return json({ error: 'Not found' }, 404)
        }
        if (!sameOrigin(request, host)) {
            return json({ error: 'Cross-site request rejected' }, 403)
        }
        return write(control, route, request)
    }
}

const pages = new Map([
    ['GET /', { body: npcAiSettingsHtml, type: 'text/html; charset=utf-8' }],
    [
        'GET /settings.js',
        { body: npcAiSettingsScript, type: 'text/javascript; charset=utf-8' },
    ],
    [
        'GET /settings.css',
        { body: npcAiSettingsStyle, type: 'text/css; charset=utf-8' },
    ],
])

async function write(
    control: SettingsControl,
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

export function openNpcAiSettings(
    control: SettingsControl,
    env: Environment
): { url: URL; stop: () => void; shared: boolean } {
    const address = npcAiSettingsAddress(env)
    const handler = createNpcAiSettingsHandler(control, address)
    const server = Bun.serve({
        hostname: address.hostname,
        port: address.port,
        fetch: handler,
    })
    return {
        url: server.url,
        shared: address.shared,
        stop: () => void server.stop(true),
    }
}

function sameOrigin(request: Request, host: string): boolean {
    if (
        request.headers.get('content-type')?.split(';')[0] !==
        'application/json'
    ) {
        return false
    }
    const site = request.headers.get('sec-fetch-site')
    if (site !== null && site !== 'same-origin') {
        return false
    }
    const origin = request.headers.get('origin')
    return origin === null || origin === `http://${host}`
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

function json(value: unknown, status = 200): Response {
    return Response.json(value, { status, headers: securityHeaders })
}
