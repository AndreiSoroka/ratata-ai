import { isIP } from 'node:net'

import { ipv4Address } from './worldAdmin'

export const loopbackHostnames = new Set([
    'localhost',
    '127.0.0.1',
    '[::1]',
    '::1',
])

export interface AdminBinding {
    port: number
    shared: boolean
    uiPort?: number
    hostname?: string
}

export function adminUiPort(env: Record<string, string | undefined>): number {
    const port = Number(env['GAME_ADMIN_UI_PORT'] ?? 4174)
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new Error('Invalid GAME_ADMIN_UI_PORT')
    }
    return port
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

export interface AdminAccess {
    local: boolean
    uiOrigin: string
    cors: boolean
}

function validAuthority(
    url: URL,
    host: string | null,
    address: AdminBinding
): boolean {
    const matchingHost =
        host === url.host || (address.port === 80 && host === `${url.host}:80`)
    const shared =
        address.shared &&
        (isIP(url.hostname.replace(/^\[|\]$/gu, '')) !== 0 ||
            url.hostname === address.hostname?.toLowerCase())
    return (
        url.protocol === 'http:' &&
        Number(url.port === '' ? 80 : url.port) === address.port &&
        matchingHost &&
        (loopbackHostnames.has(url.hostname) || shared)
    )
}

/** Match the actual listening port and authority before deriving the UI origin. */
export function adminAccess(
    request: Request,
    peer: string | undefined,
    address: AdminBinding
): AdminAccess | undefined {
    const url = URL.parse(request.url)
    if (
        url === null ||
        !validAuthority(url, request.headers.get('host'), address)
    ) {
        return undefined
    }
    const loopback = loopbackHostnames.has(url.hostname)
    const local = loopback && directLoopback(request.headers, peer)
    const origin = request.headers.get('origin')
    const site = request.headers.get('sec-fetch-site')
    const ui = new URL(url.origin)
    ui.port = String(address.uiPort ?? 4174)
    const cors = origin === ui.origin
    if (url.pathname.startsWith('/api/debug/') && (!local || !cors)) {
        return undefined
    }
    if (url.pathname === '/api/world-mode' && !local) {
        return undefined
    }
    if (url.pathname !== '/' && !validSource(cors, origin, site, url.origin)) {
        return undefined
    }
    return { local, uiOrigin: ui.origin, cors }
}

function validSource(
    cors: boolean,
    origin: string | null,
    site: string | null,
    apiOrigin: string
): boolean {
    if (cors) {
        return site === null || site === 'same-site' || site === 'same-origin'
    }
    return (
        (origin === null || origin === apiOrigin) &&
        (site === null || site === 'same-origin')
    )
}

export function adminResponse(
    response: Response,
    access?: AdminAccess
): Response {
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set(
        'Content-Security-Policy',
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.headers.set('Vary', 'Origin')
    if (access?.cors === true) {
        response.headers.set('Access-Control-Allow-Origin', access.uiOrigin)
    }
    return response
}
