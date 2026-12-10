import type {
    AdventureClientMessage,
    AdventureResourceNode,
    WorkerActivitySnapshot,
    WorkerWorkTarget,
} from '@my-game-ratata/contracts'

import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import {
    stopFieldWorkEnergyWait,
    waitForFieldWorkEnergy,
} from './fieldWorkRecovery'
import type { GatherInspection } from './harvestWork'
import { distance } from './math'
import { resourceApproach, resourceReachable } from './resourcePlacement'
import type { GameRoom } from './room'
import { completedResourceWork, workerDecisionMs } from './workerCommands'
import { approach } from './workerNavigation'
import { nearbyWorkTargets, workTarget } from './workerRequestData'
import { farmWorkAdapter } from './workerRequestFarm'

export interface WorkerStepResult {
    done: boolean
    reason: string | null
    block?: WorkerActivitySnapshot['reason']
    until?: number
    seedPlotId?: string
}
export type WorkerCommand = (
    message: AdventureClientMessage
) => AdventureActionResult
export interface WorkerWorkAdapter {
    kind: WorkerWorkTarget['kind']
    findTarget(
        actor: GameCharacter,
        room: GameRoom,
        now: number
    ): WorkerWorkTarget | undefined
    advance(
        actor: GameCharacter,
        room: GameRoom,
        target: WorkerWorkTarget,
        now: number,
        perform: WorkerCommand
    ): WorkerStepResult
}

function gatherAdapter(
    kinds: ReadonlyArray<AdventureResourceNode['kind']>
): WorkerWorkAdapter {
    const candidates = (
        room: GameRoom,
        locationId: string,
        sourceId?: string | null
    ) => {
        const nodes = room.adventureForWorkers().resourceSnapshot(locationId)
        const material = nodes.find((node) => node.id === sourceId)?.kind
        return nodes.filter(
            (node) =>
                (material === undefined || node.kind === material) &&
                kinds.includes(node.kind) &&
                node.remaining > 0 &&
                (node.source === undefined || node.phase === 'ready')
        )
    }
    return {
        kind: 'resource',
        findTarget(actor, room) {
            const node = candidates(room, actor.locationId).sort(
                (a, b) =>
                    distance(actor.position, a.position) -
                    distance(actor.position, b.position)
            )[0]
            return node === undefined ? undefined : workTarget('resource', node)
        },
        advance(actor, room, target, now, perform) {
            const node = nearbyWorkTargets(
                candidates(room, target.locationId, target.sourceId),
                target
            )[0]
            return node === undefined
                ? {
                      done: false,
                      reason: 'На рабочем участке не осталось подходящего ресурса.',
                  }
                : gatherWorkerResource(actor, room, node, now, perform)
        },
    }
}

export function advanceOriginalOreTrial(
    actor: GameCharacter,
    room: GameRoom,
    target: WorkerWorkTarget,
    now: number,
    perform: WorkerCommand
): WorkerStepResult {
    const node =
        target.sourceId === null
            ? undefined
            : room
                  .adventureForWorkers()
                  .resourceSnapshot(target.locationId, target.sourceId)[0]
    return node?.source === 'stone' &&
        node.kind === 'iron_ore' &&
        node.phase === 'ready' &&
        node.remaining > 0
        ? gatherWorkerResource(actor, room, node, now, perform)
        : { done: false, reason: 'Исходная рудная жила пока недоступна.' }
}

export function isFallbackStone<
    T extends Pick<
        AdventureResourceNode,
        'kind' | 'source' | 'phase' | 'remaining'
    >,
>(stone: T | undefined): stone is T {
    return (
        stone?.kind === 'stone' &&
        stone.source === 'stone' &&
        stone.phase === 'ready' &&
        stone.remaining > 0
    )
}

export function gatherWorkerResource(
    actor: GameCharacter,
    room: GameRoom,
    node: AdventureResourceNode,
    now: number,
    perform: WorkerCommand
): WorkerStepResult {
    const service = room.adventureForWorkers()
    if (node.source === undefined) {
        return genericGatherStep(actor, room, node, perform)
    }
    const navigation = room.navigationFor(actor)
    if (
        node.bounds !== undefined &&
        !resourceReachable(actor, node.bounds, navigation)
    ) {
        const point = resourceApproach(actor, node.bounds, navigation)
        if (point !== undefined) {
            approach(actor, room, node.locationId, point, 2)
        }
        return {
            done: false,
            reason:
                point === undefined
                    ? 'К рабочему ресурсу нет доступного пути.'
                    : null,
        }
    }
    const check = service.inspectGather(
        actor,
        node.id,
        'harvest',
        now,
        room.navigationFor(actor)
    )
    if (check.status === 'range' && check.target !== undefined) {
        approach(actor, room, node.locationId, check.target, 2)
        return {
            done: false,
            reason: actor.hasPath()
                ? null
                : 'К рабочему ресурсу нет доступного пути.',
        }
    }
    if (check.status !== 'ready') {
        return unavailableGatherStep(actor, check, now)
    }
    stopFieldWorkEnergyWait(actor, 'trial', now)
    const result = perform({ type: 'gather', nodeId: node.id })
    return {
        done: completedResourceWork(node, result),
        reason: result.error,
    }
}

function unavailableGatherStep(
    actor: GameCharacter,
    check: GatherInspection,
    now: number
): WorkerStepResult {
    if (check.status === 'energy') {
        waitForFieldWorkEnergy(actor, 'trial', now, workerDecisionMs)
        return {
            done: false,
            reason: check.reason ?? 'Восстанавливаю силы.',
            block: 'break',
        }
    }
    stopFieldWorkEnergyWait(actor, 'trial', now)
    return {
        done: false,
        reason:
            check.reason ??
            (check.status === 'cooldown'
                ? 'Работник ждёт окончания обычной рабочей паузы.'
                : 'Сейчас добыча недоступна.'),
        ...(check.reasonCode === 'tool'
            ? { block: 'unavailable' as const }
            : {}),
    }
}

function genericGatherStep(
    actor: GameCharacter,
    room: GameRoom,
    node: AdventureResourceNode,
    perform: WorkerCommand
): WorkerStepResult {
    if (!approach(actor, room, node.locationId, node.position)) {
        return {
            done: false,
            reason: actor.hasPath()
                ? null
                : 'К рабочему ресурсу нет доступного пути.',
        }
    }
    const result = perform({ type: 'gather', nodeId: node.id })
    return { done: result.accepted, reason: result.error }
}

/** Future outdoor professions supply an adapter, never another character simulation. */
export const WORKER_WORK_ADAPTERS: ReadonlyMap<string, WorkerWorkAdapter> =
    new Map([
        [
            'builder',
            {
                kind: 'construction',
                findTarget: (actor, room) => room.construction.nearest(actor),
                advance: (actor, room, target, now) =>
                    room.construction.trial(actor, target, now),
            },
        ],
        ['farmer', farmWorkAdapter],
        ['lumberjack', gatherAdapter(['wood'])],
        ['miner', gatherAdapter(['stone', 'iron_ore'])],
    ])
