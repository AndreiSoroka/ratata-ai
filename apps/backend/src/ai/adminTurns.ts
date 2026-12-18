import { randomUUID } from 'node:crypto'

import type {
    AdminPrompt,
    AdminPromptKind,
    AdminPrompts,
    AdminRecording,
    AdminTurnDetail,
    AdminTurnPage,
    AdminTurnSummary,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import { adminActor } from './adminActor'
import { NpcTurnTrace } from './adminTurnTrace'
import {
    npcCliPrompt,
    npcDialoguePromptTemplate,
    publicModelSettings,
} from './npcPrompts'
import type { NpcAiConfig, NpcAiProvider } from './types'

const maxPerActor = 50
const maxBytes = 32 * 1024 * 1024
const pageSize = 15
const recorders = new WeakMap<GameRoom, NpcRecorder>()
const sources = new WeakMap<
    GameRoom,
    { config: NpcAiConfig; provider: NpcAiProvider }
>()

export function registerNpcPrompts(
    room: GameRoom,
    config: NpcAiConfig,
    provider: NpcAiProvider
): void {
    sources.set(room, { config, provider })
}

export function adminPrompts(room: GameRoom, actorId: string): AdminPrompts {
    const source = sources.get(room)
    const npc = source?.config.npcs.find((item) => item.actorId === actorId)
    if (
        source?.config.enabled !== true ||
        npc === undefined ||
        adminActor(room, actorId) === undefined
    ) {
        return { settings: null, prompts: [] }
    }
    const { provider, config } = source
    const settings =
        provider.modelInfo === undefined
            ? publicModelSettings('custom', npc.settings)
            : provider.modelInfo(actorId, npc.settings)
    const name = settings?.provider
    if (name === undefined || name === 'custom') {
        return { settings, prompts: [] }
    }
    const kinds = promptKinds(config, provider, npc)
    return {
        settings,
        prompts: kinds.map((kind) =>
            kind === 'dialogue'
                ? npcDialoguePromptTemplate(name, npc)
                : npcCliPrompt(kind, name)
        ),
    }
}

function promptKinds(
    config: NpcAiConfig,
    provider: NpcAiProvider,
    npc: NpcAiConfig['npcs'][number]
): AdminPromptKind[] {
    const kinds: AdminPromptKind[] = ['dialogue']
    if (config.proactive !== false) {
        if (
            npc.role === 'necromancer' &&
            npc.mode !== 'dialogue_only' &&
            provider.decideNecromancer !== undefined
        ) {
            kinds.push('necromancer')
        }
        if (provider.decideAmbientConversation !== undefined) {
            kinds.push('ambient_conversation')
            if (provider.decideAmbientMemory !== undefined) {
                kinds.push('ambient_memory')
            }
        }
    }
    return kinds
}

export function getNpcRecorder(room: GameRoom): NpcRecorder {
    let recorder = recorders.get(room)
    if (recorder === undefined) {
        recorder = new NpcRecorder(room)
        recorders.set(room, recorder)
    }
    return recorder
}

export function beginNpcTrace(
    room: GameRoom,
    actorId: string,
    kind: AdminPromptKind,
    sourceId: string | null = null,
    taskId: string | null = null
): NpcTurnTrace | undefined {
    return recorders.get(room)?.begin(actorId, kind, sourceId, taskId)
}

interface Entry {
    actor: WeakRef<GameCharacter>
    view: AdminTurnDetail
    size: number
    prompts: Set<AdminPrompt>
}

function summary(view: AdminTurnDetail): AdminTurnSummary {
    return {
        id: view.id,
        actorId: view.actorId,
        kind: view.kind,
        sourceId: view.sourceId,
        taskId: view.taskId,
        startedAt: view.startedAt,
        updatedAt: view.updatedAt,
        status: view.status,
        attemptCount: view.attemptCount,
        provider: view.provider,
        model: view.model,
    }
}

function sizeOf(value: unknown): number {
    return Buffer.byteLength(JSON.stringify(value))
}

/** Per-world insertion order. Prompt definitions are immutable and charged once. */
class NpcRecorder {
    private enabled = false
    private bytes = 0
    private readonly entries = new Map<string, Entry>()
    private readonly promptUsage = new Map<AdminPrompt, number>()

    public constructor(private readonly room: GameRoom) {}

    public status(): AdminRecording {
        for (const entry of this.entries.values()) {
            this.isCurrent(entry)
        }
        return {
            recording: this.enabled,
            count: this.entries.size,
            bytes: this.bytes,
            maxBytes,
            maxPerActor,
        }
    }

    public setRecording(value: boolean): AdminRecording {
        this.enabled = value
        return this.status()
    }

    public clear(): AdminRecording {
        this.entries.clear()
        this.promptUsage.clear()
        this.bytes = 0
        return this.status()
    }

    public list(actorId: string, before?: string): AdminTurnPage {
        const rows = this.rows(actorId).reverse()
        const offset =
            before === undefined
                ? 0
                : rows.findIndex((row) => row.view.id === before) + 1
        if (before !== undefined && offset === 0) {
            return { items: [], nextBefore: null }
        }
        const items = rows
            .slice(offset, offset + pageSize)
            .map((row) => summary(row.view))
        return {
            items,
            nextBefore:
                rows.length > offset + pageSize
                    ? (items.at(-1)?.id ?? null)
                    : null,
        }
    }

    public detail(
        actorId: string,
        turnId: string
    ): AdminTurnDetail | undefined {
        const row = this.entries.get(turnId)
        return row?.view.actorId === actorId && this.isCurrent(row)
            ? structuredClone(row.view)
            : undefined
    }

    public begin(
        actorId: string,
        kind: AdminPromptKind,
        sourceId: string | null,
        taskId: string | null
    ): NpcTurnTrace | undefined {
        if (!this.enabled) {
            return undefined
        }
        const actor = adminActor(this.room, actorId)
        if (actor === undefined) {
            return undefined
        }
        const rows = this.rows(actorId)
        if (rows.length >= maxPerActor && rows[0] !== undefined) {
            this.remove(rows[0])
        }
        const id = randomUUID()
        const now = Date.now()
        const view: AdminTurnDetail = {
            id,
            actorId,
            kind,
            sourceId,
            taskId,
            startedAt: now,
            updatedAt: now,
            status: 'running',
            attemptCount: 0,
            provider: null,
            model: null,
            attempts: [],
            events: [],
        }
        const entry: Entry = {
            actor: new WeakRef(actor),
            view,
            size: 0,
            prompts: new Set(),
        }
        this.entries.set(id, entry)
        this.resize(entry)
        return new NpcTurnTrace((change) => {
            const row = this.entries.get(id)
            if (row === undefined || !this.isCurrent(row)) {
                return
            }
            try {
                change(row.view)
                row.view.updatedAt = Date.now()
                this.resize(row)
            } catch {
                // A non-serializable diagnostic must never break the active game turn.
                this.remove(row)
            }
        })
    }

    private rows(actorId: string): Entry[] {
        return [...this.entries.values()].filter(
            (row) => row.view.actorId === actorId && this.isCurrent(row)
        )
    }

    private isCurrent(entry: Entry): boolean {
        const actor = entry.actor.deref()
        if (
            actor !== undefined &&
            adminActor(this.room, entry.view.actorId) === actor
        ) {
            return true
        }
        this.remove(entry)
        return false
    }

    private resize(entry: Entry): void {
        const { view } = entry
        const attempts = view.attempts.map(({ prompt, ...call }) => {
            if (prompt !== null && !entry.prompts.has(prompt)) {
                const count = this.promptUsage.get(prompt) ?? 0
                if (count === 0) {
                    this.bytes += sizeOf(prompt)
                }
                this.promptUsage.set(prompt, count + 1)
                entry.prompts.add(prompt)
            }
            return call
        })
        const size = sizeOf({ ...view, attempts })
        this.bytes += size - entry.size
        entry.size = size
        while (this.bytes > maxBytes) {
            const oldest = this.entries.values().next().value
            if (oldest === undefined) {
                break
            }
            this.remove(oldest)
        }
    }

    private remove(entry: Entry): void {
        this.entries.delete(entry.view.id)
        this.bytes -= entry.size
        for (const prompt of entry.prompts) {
            const count = this.promptUsage.get(prompt) ?? 0
            if (count > 1) {
                this.promptUsage.set(prompt, count - 1)
            } else {
                this.bytes -= sizeOf(prompt)
                this.promptUsage.delete(prompt)
            }
        }
    }
}
