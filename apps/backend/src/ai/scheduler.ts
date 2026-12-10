import type { GameCharacter } from '../game/character'
import type { CompanionService } from '../game/companions'
import type { GameRoom } from '../game/room'
import { registerNpcPrompts } from './adminTurns'
import { NpcAiCallBudget } from './callBudget'
import type { CharacterKnowledge } from './characterKnowledge'
import { markNpcCombatReactionStarted } from './combatReactions'
import { npcCommandProblem } from './commandValidation'
import type { NpcAiDiagnostics } from './diagnostics'
import { npcDialogueContext } from './dialogueContext'
import { prepareKnowledgeCatalog } from './knowledgeCatalog'
import { npcKnowledgeInformation } from './knowledgeInformation'
import { characterKnowledgeScope } from './knowledgeScope'
import { NecromancerTurns } from './necromancerTurns'
import { acquireNpcTurnLease } from './npcTurnLease'
import { reportNpcRequestStatus } from './requestStatus'
import { createRoomKnowledge } from './roomKnowledge'
import { npcAiActorAvailable, type NpcAiActorState } from './runtimeState'
import { NpcAiAmbientCalls } from './schedulerAmbient'
import { NpcAiCallAdmission } from './schedulerCallAdmission'
import {
    prepareNpcReplyCommit,
    prepareNpcTurnEligibility,
} from './schedulerCommit'
import {
    informationCallAvailable,
    isBackgroundNpcTurn,
    prepareNpcAiTurns,
} from './schedulerPolicy'
import type { NpcAiSessionActions } from './session'
import { invokeNpcAiTurn } from './turn'
import type { NpcAiConfig, NpcAiEvent, NpcAiProvider } from './types'

export class NpcAiScheduler {
    private readonly knowledge: CharacterKnowledge
    private readonly budget: NpcAiCallBudget
    private readonly admission: NpcAiCallAdmission
    private readonly necromancerTurns: NecromancerTurns
    public readonly ambient: NpcAiAmbientCalls
    private busy = false
    private scheduled = false

    public constructor(
        private readonly room: GameRoom,
        private readonly companions: CompanionService,
        private readonly config: NpcAiConfig,
        private readonly provider: NpcAiProvider,
        private readonly clock: () => number,
        private readonly diagnostics: NpcAiDiagnostics,
        private readonly sessions: NpcAiSessionActions,
        private readonly states: Map<string, NpcAiActorState>,
        private readonly current: () => boolean,
        private readonly nextId: (kind: string) => string
    ) {
        registerNpcPrompts(room, config, provider)
        this.knowledge = createRoomKnowledge(room)
        this.budget = new NpcAiCallBudget(config.limits)
        this.ambient = new NpcAiAmbientCalls(
            room,
            config,
            provider,
            states,
            this.budget,
            () => this.schedule()
        )
        this.admission = new NpcAiCallAdmission(
            room,
            this.budget,
            sessions,
            diagnostics
        )
        this.necromancerTurns = new NecromancerTurns(
            room,
            companions,
            config,
            provider,
            clock,
            nextId,
            room.realNow
        )
        prepareKnowledgeCatalog(room, [...states.keys()])
    }

    public schedule(message?: Extract<NpcAiEvent, { kind: 'message' }>): void {
        if (
            message !== undefined &&
            (message.system !== true || message.conversationId !== undefined)
        ) {
            this.ambient.interrupt()
        }
        if (this.scheduled || !this.current()) {
            return
        }
        this.scheduled = true
        queueMicrotask(() => {
            this.scheduled = false
            if (!this.current()) {
                return
            }
            const now = this.clock()
            const wall = this.room.realNow()
            this.admission.reviewInboxes(this.states.values(), wall, now)
            if (this.busy || this.ambient.running) {
                return
            }
            const scarce = this.budget.isScarce(wall)
            const states = prepareNpcAiTurns(
                this.room,
                this.states.values(),
                now,
                scarce
            )
            for (const state of states) {
                if (this.begin(state, now, wall)) {
                    return
                }
            }
            if (!this.beginNecromancer(now, wall, scarce)) {
                this.ambient.begin(wall, scarce)
            }
        })
    }

    public beforeTick(now: number): void {
        this.necromancerTurns.maintain(now)
    }

    public interruptAdvice(): void {
        this.necromancerTurns.interrupt()
        this.ambient.interrupt()
    }

    private beginNecromancer(
        now: number,
        wall: number,
        scarce: boolean
    ): boolean {
        if (
            !this.room.allowsAutonomousNpcAi() ||
            this.budget.limit(wall, true) !== undefined
        ) {
            return false
        }
        const turn = this.necromancerTurns.begin(now, scarce)
        if (turn === undefined) {
            return false
        }
        this.busy = true
        this.budget.spend(wall, true)
        void turn.finally(() => {
            this.busy = false
            this.schedule()
        })
        return true
    }

    private begin(state: NpcAiActorState, now: number, wall: number): boolean {
        const actor = state.actor
        if (
            !npcAiActorAvailable(actor) ||
            !this.admission.allows(state, wall, now) ||
            !this.admission.withinDecisionLimit(
                state,
                now,
                this.config.limits.maxDecisionsPerTask
            )
        ) {
            return false
        }
        const combat =
            state.task?.background === 'combat_reaction' &&
            state.inbox.length === 0
        if (
            !acquireNpcTurnLease(
                this.companions,
                actor,
                state,
                now,
                combat || state.inbox[0]?.nearby !== undefined,
                this.nextId
            )
        ) {
            return false
        }
        state.dialogue = state.inbox.shift()
        this.admission.started(state.dialogue)
        delete state.budgetUntil
        markNpcCombatReactionStarted(state, this.room.realNow())
        state.controlRevision = this.companions.controlRevision(actor)
        state.turnControlRevision = state.controlRevision
        if (state.dialogue === undefined && state.task !== null) {
            state.task.steps += 1
        }
        const { departures } = this.room.social.npcSpeech.turns
        const context = npcDialogueContext(
            this.room,
            this.sessions.dialogue,
            state,
            actor,
            now,
            combat ? {} : departures.take(actor)
        )
        this.busy = true
        this.budget.spend(this.room.realNow(), isBackgroundNpcTurn(state))
        reportNpcRequestStatus(
            this.room,
            this.diagnostics,
            state,
            'thinking',
            now
        )
        this.launch(state, actor, context, combat)
        return true
    }

    private launch(
        state: NpcAiActorState,
        actor: GameCharacter,
        context: import('./types').NpcAiContext,
        combat: boolean
    ): void {
        const eligible = prepareNpcTurnEligibility(
            this.room,
            this.companions,
            state,
            actor,
            this.clock
        )
        const current = () => this.current() && eligible()
        void invokeNpcAiTurn(
            state,
            {
                ...context,
                knowledgeScope: characterKnowledgeScope(
                    actor,
                    !combat &&
                        informationCallAvailable(
                            this.room,
                            this.budget,
                            state,
                            actor,
                            this.room.realNow()
                        )
                ),
            },
            this.provider,
            current,
            {
                ...npcKnowledgeInformation({
                    state,
                    actor,
                    room: this.room,
                    companions: this.companions,
                    knowledge: this.knowledge,
                    current,
                    clock: this.clock,
                }),
                reserveCall: () =>
                    !combat &&
                    current() &&
                    this.reserveInformationCall(state, actor),
                validateReply: (reply) =>
                    npcCommandProblem(
                        this.room,
                        this.companions,
                        state,
                        reply,
                        this.clock()
                    ),
                refreshContext: () =>
                    npcDialogueContext(
                        this.room,
                        this.sessions.dialogue,
                        state,
                        actor,
                        this.clock()
                    ),
                ...prepareNpcReplyCommit(this.room, state, current, context),
            },
            this.room.realNow
        ).finally(() => {
            this.busy = false
            this.schedule()
        })
    }

    private reserveInformationCall(
        state: NpcAiActorState,
        actor: GameCharacter
    ): boolean {
        const at = this.room.realNow()
        if (
            !informationCallAvailable(this.room, this.budget, state, actor, at)
        ) {
            return false
        }
        this.budget.spend(at, isBackgroundNpcTurn(state))
        return true
    }

    public readonly budgetSnapshot = (at: number) => this.budget.snapshot(at)

    public stop(): void {
        this.ambient.stop()
        this.necromancerTurns.stop()
        this.admission.clear()
        this.knowledge.stop()
        void this.diagnostics.flush()
    }
}
