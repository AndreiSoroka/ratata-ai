export const sectionNames = {
    overview: 'Обзор',
    identity: 'Личность',
    relationships: 'Отношения',
    memory: 'Чат и память',
    knowledge: 'Знания',
    prompt: 'Промпт',
    turns: 'История решений',
} as const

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

export const roleLabels: Record<string, string> = {
    city_coordinator: 'Координатор города',
    companion: 'Спутник',
    advisor: 'Советник',
    necromancer: 'Некромант',
}

export const readinessLabels = {
    ready: 'Мир запущен',
    checking: 'Проверяем ИИ…',
    ai_unavailable: 'ИИ недоступен',
}
export const metricLabels = {
    liking: 'Симпатия',
    trust: 'Доверие',
    respect: 'Уважение',
    grudge: 'Обида',
}
export const reputationLabels = {
    honesty: 'Честность',
    usefulness: 'Польза',
    danger: 'Опасность',
}
