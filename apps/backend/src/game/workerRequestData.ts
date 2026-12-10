import {
    type AdventureClientMessage,
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    type CharacterArchetype,
    type WorkerActivitySnapshot,
    type WorkerSettlementProfile,
    type WorkerWorkTarget,
    type WorkRequestSnapshot,
} from '@my-game-ratata/contracts'

import type { FarmSowReceipt } from './adventureFarming'
import type { GameCharacter } from './character'
import { distance } from './math'
import type { WorkerFieldRoute } from './workerNavigation'
import type { WorkerWorkAdapter } from './workerRequestWork'
import type { WorkerStoneFallback } from './workerStoneFallback'

export const WORKER_SETTLEMENT_PROFILES: readonly WorkerSettlementProfile[] = [
    { cityId: CENTER_LOCATION_ID, clerkId: 'npc_friendly_girl_1' },
]
export const WORKER_REQUEST_ORPHAN_MS = 300_000
export const WORKER_REQUEST_RADIUS = 160

export function nearbyWorkTargets<
    T extends { id: string; position: { x: number; y: number } },
>(candidates: T[], target: WorkerWorkTarget): T[] {
    return candidates
        .filter(
            (candidate) =>
                distance(candidate.position, target.position) <=
                WORKER_REQUEST_RADIUS
        )
        .sort((a, b) => {
            const priority =
                Number(b.id === target.sourceId) -
                Number(a.id === target.sourceId)
            return priority !== 0
                ? priority
                : distance(a.position, target.position) -
                      distance(b.position, target.position)
        })
}

export type WorkerProductionCommand =
    | AdventureClientMessage
    | 'construction'
    | 'worker_delivery'
    | 'worker_fallback_stone_delivery'
export type WorkerProductionCheck = (
    actor: GameCharacter,
    message: WorkerProductionCommand,
    continuation?: FarmSowReceipt,
    now?: number
) => boolean

export interface WorkerRequestClaim {
    key: string
    members: Set<string>
    lastOnlineAt: number
}

export interface WorkerIncident {
    view: WorkRequestSnapshot
    cityId: string
    clerkId: string
    target: WorkerWorkTarget
    attackPoint: { locationId: string; position: { x: number; y: number } }
    trialPoint: {
        locationId: string
        position: { x: number; y: number }
    } | null
    threatId: string
    threatArchetype: CharacterArchetype
    adapter: WorkerWorkAdapter
    claim: WorkerRequestClaim | null
    published: boolean
    returnReady: boolean
    stoneFallback?: WorkerStoneFallback
    oreTrialRoute?: WorkerFieldRoute
    farmSowing?: {
        receipt: FarmSowReceipt
        point: NonNullable<WorkerIncident['trialPoint']>
    }
    seedAdvanceUsed?: true
    seedVisit?: {
        plotId: string
        retry?: { at: number; reason: string; block: 'bag' | 'seeds' }
    }
    toolRepair?: { route: WorkerFieldRoute; nextAt: number }
    threatObservedAt?: number
    activityReason?: WorkerActivitySnapshot['reason']
    activityIntent?: WorkerActivitySnapshot['intent']
    activityUntil?: number
    activityWorksite?: WorkerWorkTarget
}

export function viewWorkerIncident(
    request: WorkerIncident | undefined
): WorkRequestSnapshot | null {
    return request === undefined ? null : structuredClone(request.view)
}

export function publishedWorkerViews(
    requests: Iterable<WorkerIncident>,
    cityId?: string
): WorkRequestSnapshot[] {
    return [...requests]
        .filter(
            (request) =>
                request.published &&
                openIncident(request) &&
                request.claim === null &&
                (cityId === undefined || request.cityId === cityId)
        )
        .map((request) => structuredClone(request.view))
}

export function constructionTrialId(
    incident: WorkerIncident | undefined,
    siteId: string
) {
    return incident?.view.stage === 'working' &&
        incident.claim !== null &&
        incident.target.kind === 'construction' &&
        incident.target.sourceId === siteId
        ? incident.view.id
        : undefined
}

export function openIncident(incident: WorkerIncident): boolean {
    return !['completed', 'cancelled'].includes(incident.view.stage)
}

/** Blocking is independent of which controller currently owns the worker. */
export function isWorkerProduction(message: WorkerProductionCommand): boolean {
    return (
        typeof message === 'string' ||
        [
            'gather',
            'farm_action',
            'farm_supply',
            'craft',
            'plant_tree',
            'market_trade',
            'repair_items',
            'furnace_start',
            'oven_start',
        ].includes(message.type)
    )
}

export function workTarget(
    kind: WorkerWorkTarget['kind'],
    source: {
        id: string
        locationId: string
        position: { x: number; y: number }
    }
): WorkerWorkTarget {
    return {
        kind,
        sourceId: source.id,
        locationId: source.locationId,
        position: { ...source.position },
    }
}

export function resourceWorkTarget(
    node: AdventureResourceNode | undefined
): WorkerWorkTarget | undefined {
    return node === undefined
        ? undefined
        : {
              kind: 'resource',
              sourceId: node.id,
              locationId: node.locationId,
              position: { ...node.position },
          }
}
