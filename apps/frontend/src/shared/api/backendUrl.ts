export function resolveBackendWebSocketUrl(): string {
    const configured = import.meta.env.VITE_BACKEND_WS_URL
    if (configured) return configured

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const port = import.meta.env.VITE_BACKEND_PORT || '3000'
    return `${protocol}//${window.location.hostname}:${port}/ws`
}

export function resolveBackendHttpUrl(path: string): URL {
    const backend = new URL(resolveBackendWebSocketUrl(), window.location.href)
    backend.protocol = backend.protocol === 'wss:' ? 'https:' : 'http:'
    return new URL(path, backend.origin)
}
