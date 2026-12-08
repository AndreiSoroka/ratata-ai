import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import type { BusyResident } from '../game/roomRumorMeetings'
import {
    AmbientConversations,
    type AmbientWork,
    type AmbientWorkResult,
} from './ambientConversations'
import type { NpcAiCallBudget } from './callBudget'
import type { NpcAiActorState } from './runtimeState'
import { npcNearPlayer } from './schedulerPolicy'
import type { NpcAiConfig, NpcAiModelSettings, NpcAiProvider } from './types'

const ambientTimeoutMs = 15_000

interface AmbientCall {
    work: AmbientWork
    controller: AbortController
}

export class NpcAiAmbientCalls {
    private readonly conversations: AmbientConversations
    private ambientCall: AmbientCall | undefined

    public constructor(
        private readonly room: GameRoom,
        private readonly config: NpcAiConfig,
        private readonly provider: NpcAiProvider,
        private readonly states: ReadonlyMap<string, NpcAiActorState>,
        private readonly budget: NpcAiCallBudget,
        private readonly onAvailable: () => void
    ) {
        this.conversations = new AmbientConversations(room)
    }

    public get running(): boolean {
        return this.ambientCall !== undefined
    }

    public interruptForActor(id: string): void {
        this.conversations.interruptForActor(id)
        const work = this.ambientCall?.work
        if (work?.kind === 'conversation' && work.actorIds.includes(id)) {
            this.interrupt()
        }
    }

    public stop(): void {
        this.interrupt()
        this.conversations.cancel()
    }

    public readonly advance = (
        now: number,
        actors: Iterable<GameCharacter>,
        busy: BusyResident
    ): void => {
        if (
            !this.config.enabled ||
            this.config.proactive === false ||
            this.provider.decideAmbientConversation === undefined
        ) {
            return
        }
        this.conversations.advance(
            now,
            this.room.realNow(),
            actors,
            (actor) => {
                const state = this.states.get(actor.id)
                return (
                    busy(actor) ||
                    this.room.social.npcSpeech.turns.hasPendingFor(actor) ||
                    (state !== undefined &&
                        (state.inbox.length > 0 ||
                            state.dialogue !== undefined ||
                            state.task?.requesterId != null))
                )
            },
            this.room.allowsAutonomousNpcAi()
        )
        if (
            this.ambientCall !== undefined &&
            !this.conversations.valid(this.ambientCall.work)
        ) {
            this.interrupt()
        }
    }

    public suspend(): void {
        this.interrupt()
        this.conversations.suspend()
    }

    public begin(wall: number, scarce: boolean): void {
        const work = this.conversations.peekWork()
        if (work === undefined || !this.canAfford(work, wall, scarce)) {
            return
        }
        const settings =
            this.states.get(work.actorIds[0])?.config.settings ??
            this.config.npcs.find((npc) => npc.role === 'city_coordinator')
                ?.settings ??
            this.states.get(work.actorIds[1])?.config.settings
        if (settings === undefined) {
            return
        }
        const admitted = this.conversations.takeWork()
        if (admitted === undefined) {
            return
        }
        if (
            admitted.kind === 'memory' &&
            this.provider.decideAmbientMemory === undefined
        ) {
            this.conversations.complete(admitted, undefined)
            return
        }
        const call = { work: admitted, controller: new AbortController() }
        this.ambientCall = call
        this.budget.spend(wall, true)
        void this.runAmbient(call, {
            ...settings,
            timeoutMs: Math.min(settings.timeoutMs, ambientTimeoutMs),
        })
    }

    private canAfford(
        work: AmbientWork,
        wall: number,
        scarce: boolean
    ): boolean {
        return (
            this.room.allowsAutonomousNpcAi() &&
            this.budget.limit(wall, true) === undefined &&
            (!scarce ||
                work.actorIds.some((id) => {
                    const actor = this.room.getCharacter(id)
                    return (
                        actor !== undefined && npcNearPlayer(this.room, actor)
                    )
                }))
        )
    }

    private async runAmbient(
        call: AmbientCall,
        settings: NpcAiModelSettings
    ): Promise<void> {
        const { work, controller } = call
        const { signal } = controller
        const cancelled = Promise.withResolvers<undefined>()
        const onAbort = () => cancelled.resolve(undefined)
        signal.addEventListener('abort', onAbort, { once: true })
        const timeout = setTimeout(() => controller.abort(), settings.timeoutMs)
        let result: AmbientWorkResult | undefined
        try {
            result = await Promise.race([
                Promise.resolve().then<AmbientWorkResult | undefined>(() => {
                    signal.throwIfAborted()
                    return work.kind === 'conversation'
                        ? this.provider.decideAmbientConversation?.(
                              work.context,
                              settings,
                              signal
                          )
                        : this.provider.decideAmbientMemory?.(
                              work.context,
                              settings,
                              signal
                          )
                }),
                cancelled.promise,
            ])
        } catch {
            // The audible history is already committed and remains available to each NPC.
        } finally {
            clearTimeout(timeout)
            signal.removeEventListener('abort', onAbort)
            this.ambientCall = undefined
            this.conversations.complete(
                work,
                signal.aborted ? undefined : result
            )
            this.onAvailable()
        }
    }

    public interrupt(): void {
        const call = this.ambientCall
        if (call !== undefined && !call.controller.signal.aborted) {
            this.conversations.interrupt(call.work)
            call.controller.abort()
        }
    }
}
