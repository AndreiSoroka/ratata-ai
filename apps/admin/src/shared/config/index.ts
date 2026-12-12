import type {
    AdminCapabilities,
    AdminProviderState,
} from '@my-game-ratata/contracts'

import { type AdminMessageKey, tAdmin } from '@/shared/lib/i18n'

export const sectionNames = {
    overview: 'section.overview',
    identity: 'section.identity',
    relationships: 'section.relationships',
    memory: 'section.memory',
    knowledge: 'section.knowledge',
    prompt: 'section.prompt',
    turns: 'section.turns',
} as const satisfies Record<string, AdminMessageKey>

export type Section = keyof typeof sectionNames

function query(params: Record<string, string | undefined>) {
    const result = new URLSearchParams()
    for (const [key, value] of Object.entries(params))
        if (value) result.set(key, value)
    return result.size ? '?' + result.toString() : ''
}

export function characterHref(
    id: string,
    section: Section = 'overview',
    options: { person?: string | undefined; turn?: string | undefined } = {}
) {
    return (
        '#/characters/' +
        encodeURIComponent(id) +
        '/' +
        section +
        query(options)
    )
}

export function matrixHref(from: string, to?: string) {
    return '#/relationships' + query({ from, to })
}

export function parseRoute(hash: string) {
    const [path, search] = hash.slice(1).split('?')
    const [, page, encodedId, section] = (path ?? '').split('/')
    const params = new URLSearchParams(search)
    let actorId = ''
    try {
        actorId = decodeURIComponent(encodedId ?? '')
    } catch {
        // An incomplete URL still opens the character list.
    }
    return {
        page: page ?? '',
        actorId,
        section:
            section && Object.hasOwn(sectionNames, section)
                ? (section as Section)
                : ('overview' as const),
        person: params.get('person') ?? '',
        turn: params.get('turn') ?? '',
        from: params.get('from') ?? '',
        to: params.get('to') ?? '',
    }
}

export type AdminRoute = ReturnType<typeof parseRoute>

export const metricLabels = {
    liking: 'metric.liking',
    trust: 'metric.trust',
    respect: 'metric.respect',
    grudge: 'metric.grudge',
} as const satisfies Record<string, AdminMessageKey>

export const reputationLabels = {
    honesty: 'reputation.honesty',
    usefulness: 'reputation.usefulness',
    danger: 'reputation.danger',
} as const satisfies Record<string, AdminMessageKey>

export const sectionLabel = (section: Section) => tAdmin(sectionNames[section])
export const roleLabel = (
    role: AdminProviderState['assignments'][number]['role']
) => tAdmin(`role.${role}`)
export const readinessLabel = (state: AdminCapabilities['world']) =>
    tAdmin(`readiness.${state}`)
export const metricLabel = (metric: keyof typeof metricLabels) =>
    tAdmin(metricLabels[metric])
export const reputationLabel = (metric: keyof typeof reputationLabels) =>
    tAdmin(reputationLabels[metric])
