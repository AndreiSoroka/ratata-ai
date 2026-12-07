import type {
    NecromancerModelContext,
    NecromancerModelDecision,
} from '../game/necromancerTactics'
import type { NpcCliProvider } from './npcCliProvider'
import {
    assignNpcAiProviders,
    defaultNpcAiSelection,
    type NpcAiProviderName,
    npcAiProviderNames,
    type NpcAiProviderSelection,
    parseNpcAiSelection,
} from './providerSelection'
import {
    effectiveSettings,
    errorMessage,
    loadStoredSelection,
    type NpcAiProviderStatus,
    type NpcAiSelectionStore,
    type NpcAiSettingsView,
    probeProvider,
    settingsView,
    uncheckedEntry,
    withEnabled,
} from './providerSettings'
import {
    cliProviders,
    loadNpcAiProviderConfig,
    npcAiProviderCandidates,
    type ReadyNpcAi,
} from './startupProbe'
import type {
    NpcAiConfig,
    NpcAiContext,
    NpcAiModelSettings,
    NpcAiProvider,
    NpcAiReply,
    NpcAiRole,
} from './types'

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

interface ProviderEntry {
    provider: ProbingProvider
    config?: NpcAiConfig
    status: NpcAiProviderStatus
    check?: AbortController
    pending?: Promise<void>
    generation: number
}

/**
 * Owns the locally selected NPC AI providers. The room sees one ordinary
 * provider; each call is routed to the CLI assigned to that NPC, so the
 * selection can change while the world runs.
 */
export class NpcAiProviderControl implements NpcAiProvider {
    private readonly entries: Record<NpcAiProviderName, ProviderEntry>
    private readonly stopped = new AbortController()
    private selection: NpcAiProviderSelection = defaultNpcAiSelection()
    private storedSelection = false
    private loaded?: Promise<void>
    private world: NpcAiSettingsView['world'] = 'checking'

    public constructor(private readonly options: NpcAiProviderControlOptions) {
        const create =
            options.createProvider ?? ((name) => cliProviders[name]())
        this.entries = {
            codex: { provider: create('codex'), ...uncheckedEntry() },
            claude: { provider: create('claude'), ...uncheckedEntry() },
        }
    }

    public async verify(signal: AbortSignal): Promise<ReadyNpcAi> {
        this.world = 'checking'
        await (this.loaded ??= this.loadSelection())
        const candidates = npcAiProviderCandidates(this.options.env)
        for (const name of npcAiProviderNames) {
            if (!candidates.includes(name)) {
                this.entries[name].status = {
                    state: 'missing',
                    reason: 'GAME_AI_PROVIDER selects another provider',
                }
            }
        }
        await Promise.all(candidates.map((name) => this.check(name, signal)))
        await this.settle()
        signal.throwIfAborted()
        const passed = candidates.filter(
            (name) => this.entries[name].status.state === 'ready'
        )
        const first = passed[0]
        if (first === undefined) {
            this.world = 'ai_unavailable'
            throw new Error(
                'No configured NPC AI provider passed startup checks'
            )
        }
        if (!this.storedSelection) {
            this.selection = withEnabled(this.selection, [first])
        } else if (
            !this.activeProviders().some((name) => passed.includes(name))
        ) {
            this.selection = withEnabled(this.selection, [
                ...this.enabledNames(),
                first,
            ])
        }
        const config = this.entries[first].config
        if (config === undefined) {
            throw new Error('NPC AI provider configuration is missing')
        }
        this.world = 'ready'
        return {
            config,
            provider: this,
            name: this.activeProviders().join('+'),
        }
    }

    public view(): NpcAiSettingsView {
        return settingsView({
            world: this.world,
            selection: this.selection,
            active: this.activeProviders(),
            roster: this.roster(),
            status: (name) => this.entries[name].status,
        })
    }

    /** Applies a new selection to the next NPC turns and rechecks changed CLIs. */
    public async update(input: unknown): Promise<NpcAiSettingsView> {
        const next = parseNpcAiSelection(input)
        const usable = npcAiProviderNames.filter(
            (name) =>
                next[name].enabled &&
                this.entries[name].status.state !== 'missing'
        )
        if (usable.length === 0) {
            throw new Error('Enable at least one installed NPC AI provider')
        }
        const previous = this.selection
        this.selection = next
        this.storedSelection = true
        for (const name of npcAiProviderNames) {
            const before = previous[name]
            const after = next[name]
            const changed =
                before.model !== after.model ||
                before.reasoningEffort !== after.reasoningEffort
            const status = this.entries[name].status.state
            if (
                after.enabled &&
                status !== 'missing' &&
                (changed || status === 'failed')
            ) {
                void this.check(name, this.stopped.signal)
            }
        }
        await this.options.store?.save(next)
        return this.view()
    }

    public recheck(name: NpcAiProviderName): NpcAiSettingsView {
        if (this.entries[name].status.state !== 'missing') {
            void this.check(name, this.stopped.signal)
        }
        return this.view()
    }

    public stop(): void {
        this.stopped.abort()
    }

    public decide(
        context: NpcAiContext,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<NpcAiReply> {
        const route = this.route(context.actorId, settings)
        return route.provider.decide(context, route.settings, signal)
    }

    public decideNecromancer(
        context: NecromancerModelContext,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<NecromancerModelDecision> {
        const route = this.route(context.actorId, settings)
        return route.provider.decideNecromancer(context, route.settings, signal)
    }

    private route(actorId: string, base: NpcAiModelSettings) {
        const name = assignNpcAiProviders(
            this.roster().map((npc) => npc.actorId),
            this.activeProviders()
        ).get(actorId)
        const entry = name === undefined ? undefined : this.entries[name]
        if (name === undefined || entry?.config === undefined) {
            throw new Error('No NPC AI provider is enabled for this character')
        }
        const own =
            entry.config.npcs.find((npc) => npc.actorId === actorId)
                ?.settings ?? entry.config.defaults
        return {
            provider: entry.provider,
            settings: {
                ...effectiveSettings(own, this.selection[name]),
                timeoutMs: base.timeoutMs,
            },
        }
    }

    /** Enabled, installed providers; ones that failed their check are skipped while another works. */
    private activeProviders(): NpcAiProviderName[] {
        const installed = this.enabledNames().filter(
            (name) => this.entries[name].config !== undefined
        )
        const healthy = installed.filter(
            (name) => this.entries[name].status.state !== 'failed'
        )
        return healthy.length > 0 ? healthy : installed
    }

    private enabledNames(): NpcAiProviderName[] {
        return npcAiProviderNames.filter((name) => this.selection[name].enabled)
    }

    private roster(): Array<{ actorId: string; role: NpcAiRole }> {
        const config = npcAiProviderNames
            .map((name) => this.entries[name].config)
            .find((entry) => entry !== undefined)
        return (
            config?.npcs.map(({ actorId, role }) => ({ actorId, role })) ?? []
        )
    }

    private check(name: NpcAiProviderName, signal: AbortSignal): Promise<void> {
        const entry = this.entries[name]
        entry.check?.abort()
        const controller = new AbortController()
        entry.check = controller
        const generation = ++entry.generation
        entry.status = { state: 'checking' }
        const combined = AbortSignal.any([
            signal,
            controller.signal,
            this.stopped.signal,
        ])
        const current = () => generation === entry.generation
        const pending = this.runCheck(name, entry, combined, current)
        entry.pending = pending
        return pending
    }

    private async runCheck(
        name: NpcAiProviderName,
        entry: ProviderEntry,
        signal: AbortSignal,
        current: () => boolean
    ): Promise<void> {
        try {
            entry.config ??= await loadNpcAiProviderConfig(
                name,
                this.options.env,
                this.options.findExecutable
            )
        } catch (error) {
            if (current()) {
                entry.status = { state: 'missing', reason: errorMessage(error) }
            }
            return
        }
        try {
            await probeProvider(
                entry.provider,
                entry.config,
                this.selection[name],
                signal
            )
            if (current()) {
                entry.status = { state: 'ready' }
            }
        } catch (error) {
            if (current() && !signal.aborted) {
                entry.status = { state: 'failed', reason: errorMessage(error) }
                this.options.log?.(
                    `NPC AI provider ${name} failed its check: ${errorMessage(error)}`
                )
            }
        }
    }

    /** Waits for checks restarted while the startup checks were running. */
    private async settle(): Promise<void> {
        for (;;) {
            const pending = npcAiProviderNames
                .map((name) => this.entries[name])
                .filter((entry) => entry.status.state === 'checking')
                .flatMap((entry) =>
                    entry.pending === undefined ? [] : [entry.pending]
                )
            if (pending.length === 0) {
                return
            }
            await Promise.all(pending)
        }
    }
    private async loadSelection(): Promise<void> {
        const stored = await loadStoredSelection(this.options)
        if (stored !== undefined) {
            this.selection = stored
            this.storedSelection = true
        }
    }
}
