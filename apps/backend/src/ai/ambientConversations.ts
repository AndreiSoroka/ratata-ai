import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import type { BusyResident } from '../game/roomRumorMeetings'
import { createAmbientConversationSpeech } from '../game/speechReceipts'
import type { NpcTurnTrace } from './adminTurnTrace'
import {
    AmbientConversationMemory,
    type AmbientRecallRequest,
} from './ambientConversationMemory'
import {
    type NpcAmbientConversationContext,
    type NpcAmbientConversationReply,
    type NpcAmbientLine,
    type NpcAmbientMemoryReply,
    parseAmbientConversation,
} from './ambientConversationProtocol'
import {
    ambientConversationContext,
    type AmbientPair,
    ambientPairAvailable,
    ambientPairCurrent,
    selectAmbientPair,
} from './ambientConversationResidents'
import { AmbientConversationTrace } from './ambientConversationTrace'
import { publishedSpeechMemoryId } from './memoryObservation'

const firstConversationMs = 30_000
const conversationIntervalMs = 90_000
const noPairRetryMs = 2_000
const draftLifetimeMs = 45_000

interface DraftRequest {
    kind: 'conversation'
    actorIds: readonly [string, string]
    context: NpcAmbientConversationContext
}

export type AmbientWork = DraftRequest | AmbientRecallRequest
export type AmbientWorkResult =
    NpcAmbientConversationReply | NpcAmbientMemoryReply

interface Draft {
    trace?: AmbientConversationTrace
    pair: AmbientPair
    work: DraftRequest
    state: 'queued' | 'running' | 'complete'
    reply?: NpcAmbientConversationReply
    expiresAt: number
}

interface Scene {
    trace: AmbientConversationTrace | undefined
    pair: AmbientPair
    lines: NpcAmbientLine[]
    heard: [string[], string[]]
    next: number
    nextAt: number
}

/** The NPC scheduler supplies drafts and notes. Only the simulation advances the scene. */
export class AmbientConversations {
    private enabled = false
    private busy: BusyResident = () => true
    private nextAttemptAt: number | undefined
    private readonly recentPairs = new Map<string, number>()
    private draft: Draft | undefined
    private scene: Scene | undefined
    private readonly memory: AmbientConversationMemory

    public constructor(private readonly room: GameRoom) {
        this.memory = new AmbientConversationMemory(room)
    }

    public advance(
        now: number,
        wall: number,
        actors: Iterable<GameCharacter>,
        busy: BusyResident,
        enabled: boolean
    ): void {
        this.busy = busy
        if (!enabled) {
            this.suspend()
            return
        }
        if (!this.enabled) {
            this.enabled = true
            this.nextAttemptAt = Math.max(
                this.nextAttemptAt ?? 0,
                wall + firstConversationMs
            )
        }
        this.advanceDraft(now, wall)
        this.advanceScene(now, wall)
        this.memory.advance(wall, busy)
        if (
            this.draft === undefined &&
            this.scene === undefined &&
            !this.memory.pending &&
            wall >= (this.nextAttemptAt ?? Infinity)
        ) {
            this.prepareDraft(actors, now, wall)
        }
    }

    public peekWork(): AmbientWork | undefined {
        if (!this.enabled) {
            return undefined
        }
        const draft = this.draft
        return draft?.state === 'queued' && this.valid(draft.work)
            ? draft.work
            : this.memory.peek(this.room.realNow(), this.busy)
    }

    public takeWork(): AmbientWork | undefined {
        const work = this.peekWork()
        if (work?.kind === 'conversation' && this.draft !== undefined) {
            const startedAt = this.room.realNow()
            this.draft.state = 'running'
            this.draft.expiresAt = startedAt + draftLifetimeMs
            this.nextAttemptAt = startedAt + conversationIntervalMs
        } else if (work?.kind === 'memory') {
            this.memory.start(work)
        }
        return work
    }

    public valid(work: AmbientWork): boolean {
        if (!this.enabled) {
            return false
        }
        const wall = this.room.realNow()
        if (work.kind === 'memory') {
            return this.memory.valid(work, wall)
        }
        const draft = this.draft
        return (
            draft?.work === work &&
            draft.expiresAt > wall &&
            (draft.state === 'running'
                ? ambientPairCurrent(this.room, draft.pair)
                : this.pairAvailable(draft.pair, this.room.gameplayNow()))
        )
    }

    public complete(
        work: AmbientWork,
        result: AmbientWorkResult | undefined,
        trace?: NpcTurnTrace
    ): boolean {
        if (work.kind === 'memory') {
            return this.memory.complete(work, result)
        }
        const draft = this.draft
        if (draft?.work !== work || draft.state !== 'running') {
            return false
        }
        if (!this.valid(work)) {
            this.discardDraft()
            return false
        }
        draft.state = 'complete'
        try {
            draft.reply = parseAmbientConversation(result)
            if (trace !== undefined) {
                draft.trace = new AmbientConversationTrace(
                    trace,
                    draft.reply.lines.length
                )
            }
            return true
        } catch {
            // Invalid or unavailable drafts never become speech.
            return false
        }
    }

    public interrupt(work: AmbientWork): void {
        if (work.kind === 'memory') {
            this.memory.interrupt(work)
        } else if (this.draft?.work === work) {
            this.discardDraft()
        }
    }

    public interruptForActor(actorId: string): void {
        if (this.draft?.work.actorIds.includes(actorId) === true) {
            this.discardDraft()
        }
        if (
            this.scene?.pair.actors.some((actor) => actor.id === actorId) ===
            true
        ) {
            this.finishScene(this.room.realNow())
        }
    }

    public suspend(): void {
        this.enabled = false
        this.discardDraft()
        this.finishScene(this.room.realNow())
    }

    public cancel(): void {
        this.enabled = false
        this.discardDraft()
        this.scene?.trace?.finish()
        this.scene = undefined
        this.memory.clear()
        this.nextAttemptAt = undefined
        this.recentPairs.clear()
    }

    private discardDraft(): void {
        this.draft?.trace?.finish()
        this.draft = undefined
    }

    private advanceDraft(now: number, wall: number): void {
        const draft = this.draft
        if (draft === undefined) {
            return
        }
        if (
            draft.expiresAt <= wall ||
            (draft.state !== 'running' && !this.pairAvailable(draft.pair, now))
        ) {
            this.discardDraft()
        } else if (draft.state === 'complete') {
            this.draft = undefined
            if (draft.reply !== undefined) {
                this.scene = {
                    trace: draft.trace,
                    pair: draft.pair,
                    lines: draft.reply.lines,
                    heard: [[], []],
                    next: 0,
                    nextAt: now,
                }
            }
        }
    }

    private advanceScene(now: number, wall: number): void {
        const scene = this.scene
        if (scene === undefined) {
            return
        }
        if (!this.pairAvailable(scene.pair, now)) {
            this.finishScene(wall)
            return
        }
        const line = scene.lines[scene.next]
        if (line === undefined || scene.nextAt > now) {
            return
        }
        const listenerIndex = line.speaker === 0 ? 1 : 0
        const speaker = scene.pair.actors[line.speaker]
        const listener = scene.pair.actors[listenerIndex]
        const event = createAmbientConversationSpeech(
            speaker,
            listener,
            line.text
        )
        this.room.publishEvents([event])
        const receipt = publishedSpeechMemoryId(speaker, event.speechId)
        scene.heard[listenerIndex].push(receipt)
        scene.trace?.published(listener, receipt)
        scene.next++
        scene.nextAt =
            now +
            Math.max(4_000, Math.min(8_000, 1_200 + line.text.length * 60))
        if (scene.next >= scene.lines.length) {
            this.finishScene(wall)
        }
    }

    private finishScene(wall: number): void {
        const scene = this.scene
        this.scene = undefined
        if (scene !== undefined) {
            scene.trace?.finish()
            this.memory.prepare(scene.pair, scene.heard, wall)
        }
    }

    private prepareDraft(
        actors: Iterable<GameCharacter>,
        now: number,
        wall: number
    ): void {
        const pair = selectAmbientPair(
            this.room,
            actors,
            this.busy,
            now,
            this.recentPairs
        )
        if (pair === undefined) {
            this.nextAttemptAt = wall + noPairRetryMs
            return
        }
        this.nextAttemptAt = wall + conversationIntervalMs
        this.recentPairs.set(pair.key, wall)
        const [first, second] = pair.actors
        this.draft = {
            pair,
            work: {
                kind: 'conversation',
                actorIds: [first.id, second.id],
                context: ambientConversationContext(pair),
            },
            state: 'queued',
            expiresAt: wall + draftLifetimeMs,
        }
    }

    private pairAvailable(pair: AmbientPair, now: number): boolean {
        return ambientPairAvailable(this.room, pair, this.busy, now)
    }
}
