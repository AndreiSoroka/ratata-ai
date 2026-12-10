import type { GameReadiness } from '@my-game-ratata/contracts'

import { resolveBackendHttpUrl } from '@/shared/api'

const requestTimeoutMs = 5_000
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]']

export async function getGameReadiness(signal: AbortSignal): Promise<GameReadiness> {
    const response = await fetch(resolveBackendHttpUrl('/ready'), {
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
    })
    if (!response.ok && response.status !== 503) throw new Error('Invalid readiness response')
    const { state, debugCharacterSelection } = await readJson(response)
    if (state === 'ready' || state === 'checking' || state === 'ai_unavailable') {
        return debugCharacterSelection === true ? { state, debugCharacterSelection } : { state }
    }
    throw new Error('Invalid readiness state')
}

export function advancedSettingsUrl(): string | undefined {
    if (!loopbackHosts.includes(window.location.hostname)) return undefined
    const configured = import.meta.env.VITE_NPC_AI_SETTINGS_URL || 'http://127.0.0.1:4174/'
    if (!URL.canParse(configured)) return undefined
    const url = new URL(configured)
    if (!loopbackHosts.includes(url.hostname) || url.protocol !== 'http:') return undefined
    return url.href
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
    const value: unknown = await response.json()
    if (typeof value !== 'object' || !value || Array.isArray(value))
        throw new Error('Invalid response')
    return value as Record<string, unknown>
}
