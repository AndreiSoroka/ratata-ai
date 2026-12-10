import {
    inject,
    type InjectionKey,
    onScopeDispose,
    type Ref,
    ref,
    shallowRef,
    watch,
} from 'vue'

const apiBase = new URL(
    'http://' +
        window.location.hostname +
        ':' +
        (import.meta.env.VITE_AI_SETTINGS_PORT || '3002')
)
export const refreshKey: InjectionKey<Ref<number>> = Symbol('refresh')

export function debugPath(
    resource: string,
    params: Record<string, string | undefined> = {}
) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
        if (value) query.set(key, value)
    }
    return '/api/debug/' + resource + (query.size ? '?' + query.toString() : '')
}

class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message)
    }
}

export function errorText(reason: unknown) {
    return reason instanceof ApiError
        ? reason.message
        : 'Нет ответа от сервера. Проверьте подключение.'
}

export async function request<T>(
    path: string,
    method: 'GET' | 'PUT' | 'POST' | 'DELETE' = 'GET',
    body?: unknown,
    signal?: AbortSignal
): Promise<T> {
    const timeout = AbortSignal.timeout(15_000)
    const response = await fetch(new URL(path, apiBase), {
        method,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        ...(body === undefined
            ? {}
            : {
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(body),
              }),
    })
    if (!response.ok) {
        const fallback: Record<number, string> = {
            403: 'Доступ разрешён только на компьютере сервера.',
            404: 'Запись больше недоступна.',
            503: 'Мир ещё не готов. Дождитесь запуска.',
        }
        const problem = (await response.json().catch(() => null)) as {
            error?: string
        } | null
        throw new ApiError(
            response.status,
            fallback[response.status] ??
                problem?.error ??
                'Не удалось выполнить запрос.'
        )
    }
    return response.json() as Promise<T>
}

/** Preserve the current selection on refresh, discard stale results on navigation. */
export function useResource<T>(source: () => string | undefined, live = true) {
    const data = shallowRef<T>()
    const error = ref('')
    const loading = ref(false)
    const tick = inject(refreshKey, undefined)
    let current: AbortController | undefined
    function cancel() {
        current?.abort()
        current = undefined
        loading.value = false
    }
    async function refresh() {
        const path = source()
        if (!path || loading.value) return
        const controller = new AbortController()
        current = controller
        loading.value = true
        try {
            const value = await request<T>(
                path,
                'GET',
                undefined,
                controller.signal
            )
            if (current === controller) {
                data.value = value
                error.value = ''
            }
        } catch (reason) {
            if (current !== controller) return
            if (
                reason instanceof ApiError &&
                [403, 404, 503].includes(reason.status)
            )
                data.value = undefined
            error.value = errorText(reason)
        } finally {
            if (current === controller) {
                loading.value = false
                current = undefined
            }
        }
    }
    watch(
        source,
        () => {
            cancel()
            data.value = undefined
            error.value = ''
            void refresh()
        },
        { immediate: true }
    )
    if (live && tick) watch(tick, refresh)
    onScopeDispose(cancel)
    return { data, error, loading, refresh, cancel }
}
