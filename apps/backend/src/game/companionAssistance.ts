import {
    authoredPhrase,
    type AuthoredTextKey,
    COMPANION_REQUEST_RANGE,
    type LocalizedMessage,
} from '@my-game-ratata/contracts'

import { evaluateAssistancePolicy } from './assistancePolicy'
import type { GameCharacter } from './character'
import type { CompanionRuntime } from './companionMovement'
import { canRequest, release, sync } from './companionState'
import { canTargetByFaction } from './factions'
import { interactionRangeText } from './interactionRangeText'
import { canPerformSkillAction } from './skillProgression'

export interface AssistanceContext {
    modelConsent?: boolean
    /** A server-validated current conversation, never supplied by a client. */
    conversation?: boolean
    questCompleted(actorId: string, questId: string): boolean
    hasLineOfSight(actor: GameCharacter, npc: GameCharacter): boolean
    tileWidthFor?(actor: GameCharacter): number
}

export function companionReachText(
    actor: GameCharacter,
    context?: AssistanceContext
): string {
    return interactionRangeText(
        COMPANION_REQUEST_RANGE,
        context?.tileWidthFor?.(actor)
    )
}

export interface AssistanceResult {
    accepted: boolean
    error: string | null
    errorMessage?: LocalizedMessage
}

export function rejectAssistance(
    key: Extract<AuthoredTextKey, `scenario.helper${string}`>,
    params?: LocalizedMessage['params'],
    fallback?: string
): AssistanceResult {
    const phrase = authoredPhrase(key, params)
    return {
        accepted: false,
        error: fallback ?? phrase.text,
        errorMessage: phrase.textMessage,
    }
}

function nearbyAssistanceRefusal(
    actor: GameCharacter,
    context: AssistanceContext
): AssistanceResult {
    const tileWidth = context.tileWidthFor?.(actor)
    if (
        tileWidth === undefined ||
        !Number.isFinite(tileWidth) ||
        tileWidth <= 0
    ) {
        return rejectAssistance('scenario.helperNearby')
    }
    return rejectAssistance(
        'scenario.helperReach',
        {
            cells: Number((COMPANION_REQUEST_RANGE / tileWidth).toFixed(2)),
        },
        `Для поручения нужен свободный живой помощник ${companionReachText(actor, context)}.`
    )
}

export class CompanionAssistance {
    public constructor(
        private readonly stateFor: (npc: GameCharacter) => CompanionRuntime
    ) {}

    public readonly canAssist = (
        actor: GameCharacter,
        npc: GameCharacter,
        context: AssistanceContext,
        now: number
    ): AssistanceResult => {
        if (!assistanceAvailable(actor, npc, context, now)) {
            return nearbyAssistanceRefusal(actor, context)
        }
        if (
            actor.soul.kind !== 'spark' ||
            (actor.controllerKind === 'network_player' && !actor.connected)
        ) {
            return rejectAssistance('scenario.helperSpark')
        }
        if (
            npc.controllerKind === 'network_player' ||
            !acceptsAssistanceSource(npc, context) ||
            !npc.soul.canSpeak
        ) {
            return rejectAssistance('scenario.helperWillNotAccept')
        }
        const state = this.stateFor(npc)
        if (state.leaderId !== null && state.leaderId !== actor.id) {
            return rejectAssistance('scenario.helperAlreadyAssigned')
        }
        if (
            !evaluateAssistancePolicy(state.profile.assistancePolicy, {
                met:
                    state.metActors.has(actor.id) ||
                    context.conversation === true,
                questCompleted: (questId) =>
                    context.questCompleted(actor.id, questId),
            })
        ) {
            return assistanceRefusal(state.profile.assistancePolicy.kind)
        }
        return { accepted: true, error: null }
    }

    public readonly claimAssistance = (
        actor: GameCharacter,
        npc: GameCharacter,
        context: AssistanceContext,
        now: number
    ): AssistanceResult => {
        const result = this.canAssist(actor, npc, context, now)
        if (!result.accepted) {
            return result
        }
        const state = this.stateFor(npc)
        state.leaderId = actor.id
        state.order = 'guard'
        state.anchor = { ...npc.position }
        state.anchorLocation = npc.locationId
        sync(npc, state)
        return result
    }

    public readonly releaseAssistance = (
        actorId: string,
        npc: GameCharacter,
        options?: { preserveMovement: boolean }
    ): boolean => {
        const state = this.stateFor(npc)
        if (state.leaderId !== actorId) {
            return false
        }
        release(npc, state, options?.preserveMovement)
        return true
    }

    public readonly hasConsent = (
        actorId: string,
        npc: GameCharacter,
        leaderDeathSequence?: number
    ): boolean => {
        const state = this.stateFor(npc)
        return (
            state.leaderId === actorId &&
            (leaderDeathSequence === undefined ||
                state.leaderDeathSequence === leaderDeathSequence)
        )
    }

    public readonly capabilities = (
        npc: GameCharacter
    ): {
        canFight: boolean
        canFollow: boolean
    } => {
        const profile = this.stateFor(npc).profile
        return { canFight: profile.canFight, canFollow: profile.canFollow }
    }

    public requestError(
        actor: GameCharacter,
        npc: GameCharacter,
        context: AssistanceContext | undefined,
        now: number
    ): string | null {
        if (!this.stateFor(npc).profile.canFollow) {
            return null
        }
        return this.canAssist(
            actor,
            npc,
            context ?? {
                questCompleted: () => false,
                hasLineOfSight: () => true,
            },
            now
        ).error
    }
}

function assistanceRefusal(kind: string): AssistanceResult {
    if (kind === 'met') {
        return rejectAssistance('scenario.helperIntroduce')
    }
    if (kind === 'quest_completed') {
        return rejectAssistance('scenario.helperQuest')
    }
    return rejectAssistance('scenario.helperDeclined')
}

function assistanceAvailable(
    actor: GameCharacter,
    npc: GameCharacter,
    context: AssistanceContext,
    now: number
): boolean {
    return (
        canRequest(actor, npc) &&
        !canTargetByFaction(npc, actor, now) &&
        context.hasLineOfSight(actor, npc) &&
        canPerformSkillAction(actor, now) &&
        canPerformSkillAction(npc, now)
    )
}

function acceptsAssistanceSource(
    npc: GameCharacter,
    context: AssistanceContext
): boolean {
    return (
        npc.soul.controlSource === 'script' ||
        (context.modelConsent === true && npc.soul.controlSource === 'model')
    )
}
