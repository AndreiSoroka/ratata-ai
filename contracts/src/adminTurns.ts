/** Local admin data only. Never part of a player's world snapshot. */
export interface AdminRecording {
    recording: boolean
    count: number
    bytes: number
    maxBytes: number
    maxPerActor: number
}

export interface AdminModelSettings {
    provider: 'codex' | 'claude' | 'custom'
    model: string
    reasoningEffort: string
    serviceTier: string | null
    timeoutMs: number
}

export type AdminPromptKind =
    'dialogue' | 'necromancer' | 'ambient_conversation' | 'ambient_memory'

export interface AdminPrompt {
    kind: AdminPromptKind
    instructions: string
    /** Response schema supplied to the CLI (Claude uses an envelope). */
    schema: string
    inputPrefix: string
}

export interface AdminPrompts {
    settings: AdminModelSettings | null
    prompts: AdminPrompt[]
}

export type AdminTurnStatus =
    | 'running'
    | 'accepted'
    | 'started'
    | 'completed'
    | 'rejected'
    | 'cancelled'
    | 'timeout'
    | 'failed'

export interface AdminTurnSummary {
    id: string
    actorId: string
    kind: AdminPromptKind
    sourceId: string | null
    taskId: string | null
    startedAt: number
    updatedAt: number
    status: AdminTurnStatus
    attemptCount: number
    provider: AdminModelSettings['provider'] | null
    model: string | null
}

export interface AdminTurnPage {
    items: AdminTurnSummary[]
    nextBefore: string | null
}

export interface AdminTurnAttempt {
    number: number
    kind:
        | 'initial'
        | 'knowledge_search'
        | 'deep_memory'
        | 'city_status'
        | 'personal_quests'
        | 'savva_persuasion'
        | 'correction'
    settings: AdminModelSettings
    prompt: AdminPrompt | null
    input: Record<string, unknown>
    sent: boolean
    reply: Record<string, unknown> | null
    error: string | null
    status: 'running' | 'completed' | 'failed' | 'timeout' | 'cancelled'
    startedAt: number
    durationMs: number | null
    usage: Record<string, number> | null
}

export interface AdminTurnEvent {
    at: number
    category: string
    reason: string | null
    receiptId: string | null
    action: string | null
}

export interface AdminTurnDetail extends AdminTurnSummary {
    attempts: AdminTurnAttempt[]
    events: AdminTurnEvent[]
}
