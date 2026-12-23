import { onBeforeUnmount, ref } from 'vue'

export type ConnectionRecoveryState =
    'reconnecting' | 'failed' | 'busy' | 'unavailable' | 'invalid' | 'incompatible'

const joinTimeoutMs = 10_000
const stableConnectionMs = 15_000

export function useConnectionRecovery(options: { stop: () => void; reconnect: () => boolean }) {
    const state = ref<ConnectionRecoveryState>()
    let timeout: ReturnType<typeof setTimeout> | undefined
    let deadline = Infinity
    let automaticAt = 0

    function clear(): void {
        clearTimeout(timeout)
        timeout = undefined
        deadline = Infinity
        state.value = undefined
    }

    function cancel(): void {
        clear()
        automaticAt = 0
    }

    function failed(code?: string): void {
        if (state.value !== 'reconnecting') return
        clear()
        state.value = failureState(code)
        options.stop()
    }

    function retry(): void {
        if (state.value !== 'failed' && state.value !== 'busy') return
        state.value = 'reconnecting'
        automaticAt = Infinity
        deadline = performance.now() + joinTimeoutMs
        if (!options.reconnect()) {
            deadline = Infinity
            state.value = 'unavailable'
            return
        }
        timeout = setTimeout(failed, joinTimeoutMs)
    }

    function disconnected(): void {
        options.stop()
        state.value = 'failed'
        if (performance.now() >= automaticAt) retry()
    }

    function accept(): boolean {
        // A background tab can deliver the socket message before an overdue timer.
        if (performance.now() >= deadline) {
            failed()
            return false
        }
        clear()
        return true
    }

    function ready(): void {
        // Only the first ready map after a successful return starts the stability period.
        if (automaticAt === Infinity) automaticAt = performance.now() + stableConnectionMs
    }

    onBeforeUnmount(cancel)
    return { state, disconnected, retry, accept, ready, failed, cancel }
}

function failureState(code: string | undefined): ConnectionRecoveryState {
    switch (code) {
        case 'resume_busy':
            return 'busy'
        case 'resume_invalid':
            return 'invalid'
        case 'protocol':
            return 'incompatible'
        default:
            return 'failed'
    }
}
