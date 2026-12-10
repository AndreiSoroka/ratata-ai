import type {
    AdminNpcMemory,
    AdminNpcPromptMessage,
    AdminNpcRuntime,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import type { NpcAiActorState } from './runtimeState'
import type { NpcAiScheduler } from './scheduler'
import type { NpcAiConfig, NpcAiTask } from './types'

type BudgetReader = Pick<NpcAiScheduler, 'budgetSnapshot'>

/** Keep scheduler objects, leases, provider configuration and pending drafts private. */
export function inspectNpcController(
    actor: GameCharacter,
    state: NpcAiActorState | undefined,
    config: NpcAiConfig,
    active: boolean,
    scheduler: BudgetReader
) {
    if (state?.actor !== actor || actor.controllerKind === 'network_player') {
        return undefined
    }
    // The necromancer has a separate tactical scheduler alongside its dialogue state.
    const configured = config.npcs.find((item) => item.actorId === actor.id)
    return {
        role: state.config.role,
        mode: configured?.mode ?? 'controller',
        aiEnabled: config.enabled,
        runtime: (now: number, wall: number): AdminNpcRuntime => ({
            active,
            thinking: state.controller !== undefined,
            awaitingFreshRequest: state.awaitingFreshRequest,
            tradePaused: state.tradePausedAt !== undefined,
            pendingAction: pendingAction(state),
            task: currentTask(state.task),
            dialogue:
                state.dialogue === undefined ? null : message(state.dialogue),
            inbox: state.inbox.map(message),
            waitMs: Math.max(0, state.nextAt - now),
            budgetWaitMs:
                state.budgetUntil === Infinity
                    ? null
                    : Math.max(0, (state.budgetUntil ?? 0) - wall),
            maxDecisionsPerTask: config.limits.maxDecisionsPerTask,
            budget: scheduler.budgetSnapshot(wall),
        }),
        summaries: (personId?: string) => summaries(state, personId),
    }
}

function pendingAction(state: NpcAiActorState): string | null {
    return (
        state.pending?.decision.type ??
        state.attack?.decision.type ??
        state.guide?.decision.type ??
        (state.cartTask === undefined ? null : 'tow_cart')
    )
}

function currentTask(task: NpcAiTask | null): AdminNpcRuntime['task'] {
    if (task === null) {
        return null
    }
    const { id, requesterId, request, steps, background, deadline, targetId } =
        task
    return {
        id,
        requesterId,
        request,
        steps,
        ...(background === undefined ? {} : { background }),
        ...(deadline === undefined ? {} : { deadline }),
        ...(targetId === undefined ? {} : { targetId }),
    }
}

function message(
    entry: NpcAiActorState['inbox'][number]
): AdminNpcPromptMessage {
    return {
        id: entry.id,
        at: entry.at,
        senderId: entry.senderId,
        channel: entry.channel ?? 'say',
        text: entry.text,
        system: entry.system === true,
    }
}

function summaries(
    state: NpcAiActorState,
    personId?: string
): Pick<AdminNpcMemory, 'memory' | 'conversations'> {
    const conversations = [...state.conversations]
        .filter(
            ([key]) =>
                personId === undefined ||
                key === 'say:' + personId ||
                key === 'whisper:' + personId
        )
        .map(([key, summary]) => ({ key, summary }))
    return { memory: personId === undefined ? state.memory : '', conversations }
}
