import {
    computed,
    inject,
    type InjectionKey,
    onScopeDispose,
    type Ref,
    ref,
    shallowRef,
    watch,
} from 'vue'

import {
    type AdminMessageKey,
    adminServerErrorText,
    tAdmin,
} from '@/shared/lib/i18n'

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
        message: string,
        readonly code: string | undefined
    ) {
        super(message)
    }
}

const statusMessage: Partial<Record<number, AdminMessageKey>> = {
    403: 'error.admin_unavailable',
    404: 'error.record_unavailable',
    503: 'error.world_not_ready',
}

export function errorText(reason: unknown) {
    if (!(reason instanceof ApiError)) return tAdmin('error.network')
    return (
        adminServerErrorText(reason.code) ??
        (reason.message ||
            tAdmin(statusMessage[reason.status] ?? 'error.request_failed'))
    )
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
        const problem = (await response.json().catch(() => null)) as {
            error?: unknown
            code?: unknown
        } | null
        throw new ApiError(
            response.status,
            typeof problem?.error === 'string' && problem.error.trim()
                ? problem.error
                : '',
            typeof problem?.code === 'string' ? problem.code : undefined
        )
    }
    return response.json() as Promise<T>
}

/** Preserve the current selection on refresh, discard stale results on navigation. */
export function useResource<T>(source: () => string | undefined, live = true) {
    const data = shallowRef<T>()
    const failure = shallowRef<{ reason: unknown }>()
    const error = computed(() =>
        failure.value ? errorText(failure.value.reason) : ''
    )
    const loading = ref(false)
    const tick = inject(refreshKey, undefined)
    let current: AbortController | undefined
    function cancel() {
        current?.abort()
        current = undefined
        loading.value = false
    }
    function clearError() {
        failure.value = undefined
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
                clearError()
            }
        } catch (reason) {
            if (current !== controller) return
            if (
                reason instanceof ApiError &&
                [403, 404, 503].includes(reason.status)
            )
                data.value = undefined
            failure.value = { reason }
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
            clearError()
            void refresh()
        },
        { immediate: true }
    )
    if (live && tick) watch(tick, refresh)
    onScopeDispose(cancel)
    return { data, error, loading, refresh, cancel, clearError }
}
