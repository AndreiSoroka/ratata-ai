import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import type { NpcCliProvider } from './npcCliProvider'
import {
    assignNpcAiProviders,
    npcAiProviderCatalog,
    type NpcAiProviderName,
    npcAiProviderNames,
    type NpcAiProviderSelection,
    parseNpcAiSelection,
} from './providerSelection'
import { startupProbes } from './startupProbe'
import type { NpcAiConfig, NpcAiModelSettings, NpcAiRole } from './types'

type ProbingProvider = Pick<
    NpcCliProvider,
    'probe' | 'decide' | 'decideNecromancer'
>

export interface NpcAiProviderControlOptions {
    env: Record<string, string | undefined>
    findExecutable: (command: string) => string | null
    createProvider?: (name: NpcAiProviderName) => ProbingProvider
    store?: NpcAiSelectionStore
    log?: (message: string) => void
}

export interface ProviderEntry {
    provider: ProbingProvider
    config?: NpcAiConfig
    status: NpcAiProviderStatus
    check?: AbortController
    pending?: Promise<void>
    generation: number
}

export type NpcAiProviderStatus =
    | { state: 'checking' }
    | { state: 'ready' }
    | { state: 'failed'; reason: string }
    | { state: 'missing'; reason: string }

export type NpcAiSettingsView =
    import('@my-game-ratata/contracts').AdminProviderState

export interface NpcAiSelectionStore {
    load(): Promise<unknown>
    save(selection: NpcAiProviderSelection): Promise<void>
}

export function effectiveSettings(
    own: NpcAiModelSettings,
    choice: NpcAiProviderSelection[NpcAiProviderName]
): NpcAiModelSettings {
    return {
        ...own,
        model: choice.model,
        reasoningEffort:
            choice.reasoningEffort === 'config'
                ? own.reasoningEffort
                : choice.reasoningEffort,
    }
}

export function fileSelectionStore(path: string): NpcAiSelectionStore {
    return {
        async load() {
            let text: string
            try {
                text = await readFile(path, 'utf8')
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                    return undefined
                }
                throw error
            }
            const file = JSON.parse(text) as unknown
            if (
                file === null ||
                typeof file !== 'object' ||
                (file as Record<string, unknown>)['version'] !== 1
            ) {
                throw new Error('Unsupported selection file')
            }
            return (file as Record<string, unknown>)['selection']
        },
        async save(selection) {
            await mkdir(dirname(path), { recursive: true })
            const temporary = `${path}.${String(process.pid)}.tmp`
            await writeFile(
                temporary,
                `${JSON.stringify({ version: 1, selection }, null, 4)}\n`
            )
            await rename(temporary, path)
        },
    }
}

export function withEnabled(
    selection: NpcAiProviderSelection,
    enabled: readonly NpcAiProviderName[]
): NpcAiProviderSelection {
    return {
        codex: { ...selection.codex, enabled: enabled.includes('codex') },
        claude: { ...selection.claude, enabled: enabled.includes('claude') },
    }
}

/** Runs the startup probes with the model and effort chosen for this provider. */
export async function probeProvider(
    provider: Pick<NpcCliProvider, 'probe'>,
    config: NpcAiConfig,
    choice: NpcAiProviderSelection[NpcAiProviderName],
    signal: AbortSignal
): Promise<void> {
    const probeConfig = {
        ...config,
        npcs: config.npcs.map((npc) => ({
            ...npc,
            settings: effectiveSettings(npc.settings, choice),
        })),
    }
    for (const { schema, settings } of startupProbes(probeConfig)) {
        await provider.probe(schema, settings, signal)
    }
}

/** A missing, unreadable or outdated file keeps the startup default. */
export async function loadStoredSelection(options: {
    store?: NpcAiSelectionStore
    log?: (message: string) => void
}): Promise<NpcAiProviderSelection | undefined> {
    try {
        const stored = await options.store?.load()
        return stored === undefined ? undefined : parseNpcAiSelection(stored)
    } catch (error) {
        options.log?.(
            `Ignoring saved NPC AI provider selection: ${
                error instanceof Error ? error.message : 'Unknown error'
            }`
        )
        return undefined
    }
}

export function settingsView(input: {
    world: NpcAiSettingsView['world']
    selection: NpcAiProviderSelection
    active: readonly NpcAiProviderName[]
    roster: ReadonlyArray<{ actorId: string; role: NpcAiRole }>
    status: (name: NpcAiProviderName) => NpcAiProviderStatus
}): NpcAiSettingsView {
    const assignments = assignNpcAiProviders(
        input.roster.map((npc) => npc.actorId),
        input.active
    )
    return {
        world: input.world,
        providers: npcAiProviderNames.map((name) => ({
            name,
            label: npcAiProviderCatalog[name].label,
            status: input.status(name),
            choice: input.selection[name],
            active: input.active.includes(name),
            models: npcAiProviderCatalog[name].models,
            efforts: npcAiProviderCatalog[name].efforts,
        })),
        assignments: input.roster.map(({ actorId, role }) => ({
            actorId,
            role,
            provider: assignments.get(actorId) ?? null,
        })),
    }
}

export function uncheckedEntry(): {
    status: NpcAiProviderStatus
    generation: number
} {
    return { status: { state: 'checking' }, generation: 0 }
}

export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error'
}
