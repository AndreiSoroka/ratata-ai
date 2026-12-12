/** Local admin API. These DTOs are never included in game snapshots. */
export type AdminApiErrorCode =
    | 'admin_unavailable'
    | 'request_failed'
    | 'cross_site_rejected'
    | 'method_not_allowed'
    | 'invalid_world_mode'
    | 'world_settings_unavailable'
    | 'invalid_request'
    | 'unknown_provider'
    | 'provider_selection_failed'
    | 'not_found'
    | 'record_unavailable'
    | 'invalid_relationship_pair'
    | 'invalid_recording'
    | 'invalid_search_query'
    | 'search_interrupted'
    | 'search_actor_changed'
    | 'world_not_ready'
    | 'search_busy'

export interface AdminApiError {
    error: string
    code?: AdminApiErrorCode
}

export interface AdminCapabilities {
    local: boolean
    providers: boolean
    world: 'checking' | 'ai_unavailable' | 'ready'
    profile: 'standard' | 'debug'
}

export type AdminProviderName = 'codex' | 'claude'
export type AdminEffort =
    'config' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'
export interface AdminProviderChoice {
    enabled: boolean
    model: string
    reasoningEffort: AdminEffort
}

export interface AdminProviderState {
    world: AdminCapabilities['world']
    providers: Array<{
        name: AdminProviderName
        label: string
        status:
            | { state: 'checking' | 'ready' }
            | { state: 'missing' | 'failed'; reason: string }
        choice: AdminProviderChoice
        active: boolean
        models: readonly string[]
        efforts: readonly AdminEffort[]
    }>
    assignments: Array<{
        actorId: string
        role: 'city_coordinator' | 'companion' | 'advisor' | 'necromancer'
        provider: AdminProviderName | null
    }>
}

export interface AdminArticle {
    id: string
    group: string
    source: string
    text: string
    aliases?: readonly string[]
    extends?: string
    locationId?: string
}
export interface AdminKnowledge {
    topics: string[]
    expertise: string[]
    entries: AdminArticle[]
}

export interface AdminSearchScore {
    lexical: number
    semantic: number | null
    score: number
}
export interface AdminSearchResult {
    query: string
    mode: 'lexical' | 'hybrid'
    entries: Array<AdminArticle & AdminSearchScore>
    memories: Array<
        AdminSearchScore & {
            id: string
            text: string
            source: string
            at: number
            senderId: string
        }
    >
}
