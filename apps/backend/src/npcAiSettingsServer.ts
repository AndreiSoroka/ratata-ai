import {
    type AdminApiError,
    type AdminApiErrorCode,
    type AdminCapabilities,
    type AdminProviderState,
    isWorldEmptyMode,
    type WorldEmptyMode,
} from '@my-game-ratata/contracts'

import {
    type AdminAccess,
    adminAccess,
    type AdminBinding,
    adminResponse,
    adminUiPort,
    loopbackHostnames,
} from './adminAccess'
import { createAdminDebugHandler } from './adminDebug'
import type { NpcAiProviderControl } from './ai/providerControl'
import { isNpcAiProviderName } from './ai/providerSelection'
import type { GameRoom } from './game/room'
import { readAdminPayload } from './worldAdminPayload'

type Environment = Record<string, string | undefined>
type ProviderControl = Pick<NpcAiProviderControl, 'view' | 'update' | 'recheck'>

interface WorldModeControl {
    readMode(): WorldEmptyMode
    writeMode(mode: WorldEmptyMode): void
}

interface SettingsControls {
    room?: () => GameRoom | undefined
    readiness?: () => AdminCapabilities['world']
    profile?: AdminCapabilities['profile']
    worldMode: WorldModeControl
    npcAi?: ProviderControl | undefined
}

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

export function createNpcAiSettingsHandler(
    controls: SettingsControls,
    address: AdminBinding
) {
    const debug = createAdminDebugHandler(controls.room)
    return async (request: Request, peer?: string): Promise<Response> => {
        const access = adminAccess(request, peer, address)
        if (access === undefined) {
            return adminResponse(
                error('admin_unavailable', 'Admin unavailable', 403)
            )
        }
        try {
            const url = new URL(request.url)
            const response =
                request.method === 'OPTIONS'
                    ? preflight(access)
                    : url.pathname.startsWith('/api/debug/')
                      ? await debug(request, url)
                      : await settingsApi(controls, request, url, access)
            return adminResponse(response, access)
        } catch {
            return adminResponse(
                error(
                    'request_failed',
                    'Не удалось получить данные сервера.',
                    500
                ),
                access
            )
        }
    }
}

function preflight(access: AdminAccess): Response {
    if (!access.cors) {
        return error('cross_site_rejected', 'Cross-site request rejected', 403)
    }
    return new Response(null, {
        status: 204,
        headers: {
            'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
            'Access-Control-Allow-Headers': 'Content-Type',
        },
    })
}

function settingsApi(
    controls: SettingsControls,
    request: Request,
    url: URL,
    access: AdminAccess
): Response | Promise<Response> {
    const route = `${request.method} ${url.pathname}`
    if (url.pathname === '/api/world-mode') {
        return handleWorldMode(controls.worldMode, request)
    }
    if (route === 'GET /') {
        return new Response(null, {
            status: 302,
            headers: { Location: `${access.uiOrigin}/` },
        })
    }
    if (route === 'GET /api/capabilities') {
        return json({
            local: access.local,
            providers: controls.npcAi !== undefined,
            world:
                controls.readiness?.() ??
                controls.npcAi?.view().world ??
                'ready',
            profile: controls.profile ?? 'standard',
        } satisfies AdminCapabilities)
    }
    return handleProvider(controls.npcAi, route, request)
}

async function handleWorldMode(
    control: WorldModeControl,
    request: Request
): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'PUT') {
        return error('method_not_allowed', 'Method not allowed', 405, {
            Allow: 'GET, PUT',
        })
    }
    try {
        if (request.method === 'PUT') {
            const body = await readAdminPayload(request)
            if (
                body === undefined ||
                Object.keys(body).length !== 1 ||
                !isWorldEmptyMode(body['mode'])
            ) {
                return error('invalid_world_mode', 'Invalid world mode', 400)
            }
            control.writeMode(body['mode'])
        }
        return json({ mode: control.readMode() })
    } catch {
        return error(
            'world_settings_unavailable',
            'World settings unavailable',
            500
        )
    }
}

/** CLI and filesystem errors can contain invocation details or local paths. */
function publicState(view: AdminProviderState): Response {
    return json({
        ...view,
        providers: view.providers.map((provider) => {
            const { state } = provider.status
            if (state !== 'missing' && state !== 'failed') {
                return provider
            }
            const reason =
                state === 'missing'
                    ? 'Проверьте установку и конфигурацию CLI на сервере.'
                    : 'Проверьте авторизацию, доступность модели и лимиты провайдера.'
            return { ...provider, status: { state, reason } }
        }),
    } satisfies AdminProviderState)
}

async function writeProvider(
    control: ProviderControl,
    route: string,
    request: Request
): Promise<Response> {
    const body = await readAdminPayload(request, maxBodyBytes)
    if (body === undefined) {
        return error('invalid_request', 'Invalid request', 400)
    }
    if (route === 'POST /api/check') {
        const name = body['provider']
        return isNpcAiProviderName(name)
            ? publicState(control.recheck(name))
            : error('unknown_provider', 'Unknown provider', 400)
    }
    try {
        return publicState(await control.update(body['selection']))
    } catch {
        return error(
            'provider_selection_failed',
            'Не удалось сохранить выбор. Проверьте модель и доступность провайдеров.',
            400
        )
    }
}

function handleProvider(
    control: ProviderControl | undefined,
    route: string,
    request: Request
): Response | Promise<Response> {
    if (control === undefined) {
        return error('not_found', 'Not found', 404)
    }
    switch (route) {
        case 'GET /api/state':
            return publicState(control.view())
        case 'PUT /api/selection':
        case 'POST /api/check':
            if (
                request.headers.get('content-type')?.split(';')[0] !==
                'application/json'
            ) {
                return error(
                    'cross_site_rejected',
                    'Cross-site request rejected',
                    403
                )
            }
            return writeProvider(control, route, request)
        default:
            return error('not_found', 'Not found', 404)
    }
}

export function openNpcAiSettings(
    controls: SettingsControls,
    env: Environment
): { url: URL; stop: () => void; shared: boolean } {
    const address = npcAiSettingsAddress(env)
    const uiPort = adminUiPort(env)
    if (address.port === uiPort) {
        throw new Error('Admin UI and API require separate ports')
    }
    const handler = createNpcAiSettingsHandler(controls, {
        ...address,
        uiPort,
    })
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

function error(
    code: AdminApiErrorCode,
    message: string,
    status: number,
    headers?: Record<string, string>
): Response {
    return json(
        { error: message, code } satisfies AdminApiError,
        status,
        headers
    )
}

function json(
    value: unknown,
    status = 200,
    headers: Record<string, string> = {}
): Response {
    return Response.json(value, {
        status,
        headers,
    })
}
