import type { NpcAiModelSettings } from './types'

export const npcAiProviderNames = ['codex', 'claude'] as const
export type NpcAiProviderName = (typeof npcAiProviderNames)[number]

/** `config` keeps each NPC's authored effort, for example the fast necromancer. */
export type NpcAiEffortChoice = 'config' | NpcAiModelSettings['reasoningEffort']

export interface NpcAiProviderChoice {
    enabled: boolean
    model: string
    reasoningEffort: NpcAiEffortChoice
}

export type NpcAiProviderSelection = Record<
    NpcAiProviderName,
    NpcAiProviderChoice
>

interface ProviderCatalogEntry {
    label: string
    defaultModel: string
    models: readonly string[]
    efforts: readonly NpcAiEffortChoice[]
}

export const npcAiProviderCatalog: Readonly<
    Record<NpcAiProviderName, ProviderCatalogEntry>
> = {
    codex: {
        label: 'Codex CLI',
        defaultModel: 'gpt-6-luna',
        models: ['gpt-6-luna'],
        efforts: ['config', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
    },
    claude: {
        label: 'Claude Code CLI',
        defaultModel: 'sonnet',
        models: ['sonnet', 'opus', 'haiku'],
        efforts: ['config', 'low', 'medium', 'high', 'xhigh', 'max'],
    },
}

export function isNpcAiProviderName(
    input: unknown
): input is NpcAiProviderName {
    return input === 'codex' || input === 'claude'
}

export function defaultNpcAiSelection(
    enabled: readonly NpcAiProviderName[] = []
): NpcAiProviderSelection {
    return {
        codex: defaultChoice('codex', enabled.includes('codex')),
        claude: defaultChoice('claude', enabled.includes('claude')),
    }
}

function defaultChoice(
    name: NpcAiProviderName,
    enabled: boolean
): NpcAiProviderChoice {
    return {
        enabled,
        model: npcAiProviderCatalog[name].defaultModel,
        reasoningEffort: 'config',
    }
}

const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._:/[\]-]{0,149}$/u

/** Parses untrusted settings-page or stored input. Unknown keys are ignored. */
export function parseNpcAiSelection(input: unknown): NpcAiProviderSelection {
    const record = object(input, 'selection')
    const selection = {} as NpcAiProviderSelection
    for (const name of npcAiProviderNames) {
        const choice = object(record[name], name)
        const { enabled, model, reasoningEffort } = choice
        if (typeof enabled !== 'boolean') {
            throw invalid(`${name}.enabled must be a boolean`)
        }
        if (typeof model !== 'string' || !modelPattern.test(model)) {
            throw invalid(`${name}.model is not a valid model name`)
        }
        if (
            !npcAiProviderCatalog[name].efforts.includes(
                reasoningEffort as NpcAiEffortChoice
            )
        ) {
            throw invalid(`${name}.reasoningEffort is unsupported`)
        }
        selection[name] = {
            enabled,
            model,
            reasoningEffort: reasoningEffort as NpcAiEffortChoice,
        }
    }
    return selection
}

/**
 * Spreads the roster across the active providers in roster order, so each NPC
 * keeps one model for its whole conversation and mixed setups stay balanced.
 */
export function assignNpcAiProviders(
    actorIds: readonly string[],
    active: readonly NpcAiProviderName[]
): Map<string, NpcAiProviderName> {
    const assignments = new Map<string, NpcAiProviderName>()
    if (active.length === 0) {
        return assignments
    }
    actorIds.forEach((actorId, index) => {
        const name = active[index % active.length]
        if (name !== undefined) {
            assignments.set(actorId, name)
        }
    })
    return assignments
}

function object(input: unknown, name: string): Record<string, unknown> {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw invalid(`${name} must be an object`)
    }
    return input as Record<string, unknown>
}

function invalid(message: string): Error {
    return new Error(`Invalid NPC AI provider selection: ${message}`)
}
