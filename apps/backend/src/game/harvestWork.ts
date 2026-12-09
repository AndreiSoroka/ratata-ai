import {
    type AdventureResourceNode,
    ARTISAN_STARS,
    type AuthoredPhrase,
    authoredPhrase,
    type GameEventPayload,
    type GatherOperation,
    type LocalizedMessage,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { hasStar } from './constellations'
import { effectiveMaxEnergy } from './effectiveResources'
import {
    fieldStrikeEvent,
    gatherResultNotice,
    successfulGatherEvents,
} from './harvestFeedback'
import {
    commitGatherYield,
    completeGatherOperation,
    gatheringTool,
    growLogMoss,
    harvestOutputs,
    isFieldStrikeHarvest,
    operationMatches,
    recordLogStrike,
} from './harvestRules'
import { type HarvestDrops, recordFieldYield } from './harvestYield'
import { canAddInventoryItems, type InventoryItemInstance } from './inventory'
import { resetMartyrStreak } from './martyr'
export {
    growLogMoss,
    STONE_REGROW_MS,
    stumpBounds,
    TREE_GROW_MS,
} from './harvestRules'
export type { HarvestDrops } from './harvestYield'

import { recordFieldWorkSwing } from './fieldWorkRecovery'
import { wearItem } from './itemDurability'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import { startProfessionAction } from './professionAction'
import { resourceApproach, resourceReachable } from './resourcePlacement'
import { recordLifeWorkSpend } from './resourcePractice'
import { canPerformSkillAction } from './skillProgression'
import { parkCart } from './worldCart'

const workLocks = new WeakMap<GameCharacter, number>()
export interface GatherInspection {
    status: 'ready' | 'range' | 'cooldown' | 'energy' | 'stop'
    target?: Vector2
    reason?: string
    reasonMessage?: LocalizedMessage
    reasonCode?: 'energy' | 'capacity' | 'tool'
    tool?: InventoryItemInstance | undefined
}
export function workReady(
    actor: GameCharacter,
    state: PlayerAdventure,
    now: number
): boolean {
    return canPerformSkillAction(actor, now) && now >= state.gatherAllowedAt
}
export function inspectGather(
    actor: GameCharacter,
    state: PlayerAdventure,
    node: AdventureResourceNode,
    operation: GatherOperation,
    now: number,
    navigation?: NavigationService
): GatherInspection {
    const stop = (
        reason: AuthoredPhrase,
        reasonCode?: GatherInspection['reasonCode']
    ): GatherInspection => ({
        status: 'stop',
        reason: reason.text,
        reasonMessage: reason.textMessage,
        ...(reasonCode === undefined ? {} : { reasonCode }),
    })
    if (
        !gatherActorAvailable(actor, node, now) ||
        navigation === undefined ||
        node.bounds === undefined
    ) {
        return stop(authoredPhrase('resource.workUnavailable'))
    }
    if (!operationMatches(node, operation)) {
        return stop(authoredPhrase('resource.sourceChanged'))
    }
    const work = gatheringTool(actor, node, operation)
    if (work === undefined) {
        return stop(missingToolNotice(actor, operation), 'tool')
    }
    const energyRefusal = workEnergyRefusal(
        actor,
        work.energy,
        isFieldStrikeHarvest(node, operation)
    )
    if (energyRefusal !== undefined) {
        return stop(energyRefusal, 'energy')
    }
    if (
        !canAddInventoryItems(actor.inventory, harvestOutputs(node, operation))
    ) {
        return stop(authoredPhrase('resource.workNoSpacePreserved'), 'capacity')
    }
    if (resourceReachable(actor, node.bounds, navigation)) {
        return inspectNearbyWork(actor, state, now, work)
    }
    const target = resourceApproach(actor, node.bounds, navigation, 240)
    return target === undefined
        ? stop(authoredPhrase('resource.workUnreachable'))
        : { status: 'range', target }
}

function workEnergyRefusal(
    actor: GameCharacter,
    paid: number,
    fieldStrike: boolean
): AuthoredPhrase | undefined {
    if (actor.energy >= paid) {
        return undefined
    }
    if (!fieldStrike) {
        return authoredPhrase('resource.workEnergy', { energy: paid })
    }
    return effectiveMaxEnergy(actor) < paid
        ? authoredPhrase('resource.workMaxEnergy')
        : undefined
}

function inspectNearbyWork(
    actor: GameCharacter,
    state: PlayerAdventure,
    now: number,
    work: NonNullable<ReturnType<typeof gatheringTool>>
): GatherInspection {
    if (now < state.gatherAllowedAt || actor.isActionLocked(now)) {
        return { status: 'cooldown' }
    }
    if (actor.energy < work.energy) {
        const notice = authoredPhrase('resource.workEnergy', {
            energy: work.energy,
        })
        return {
            status: 'energy',
            reason: notice.text,
            reasonMessage: notice.textMessage,
            reasonCode: 'energy',
        }
    }
    return { status: 'ready', tool: work.tool }
}

function missingToolNotice(
    actor: GameCharacter,
    operation: GatherOperation
): AuthoredPhrase {
    const fromBag = hasStar(actor, ARTISAN_STARS.root)
    if (operation === 'clear_stump') {
        return authoredPhrase(
            fromBag
                ? 'resource.axeAvailableRequired'
                : 'resource.axeEquippedRequired'
        )
    }
    return authoredPhrase(
        fromBag
            ? 'resource.toolAvailableRequired'
            : 'resource.toolEquippedRequired'
    )
}

export function resolveGather(
    actor: GameCharacter,
    state: PlayerAdventure,
    node: AdventureResourceNode,
    now: number,
    navigation?: NavigationService,
    drops?: HarvestDrops,
    operation: GatherOperation = 'harvest'
): GameEventPayload[] {
    growLogMoss(node, now)
    const check = inspectGather(actor, state, node, operation, now, navigation)
    if (check.status !== 'ready') {
        recordGatherRefusal(state, check)
        return []
    }
    const work = gatheringTool(actor, node, operation)
    if (work === undefined) {
        return []
    }
    const portion = commitGatherYield(actor, node, operation, drops?.random)
    if (portion === undefined) {
        setAuthoredNotice(state, 'resource.workNoSpace')
        return []
    }
    parkCart(actor)
    const { complete, outputs } = portion
    resetMartyrStreak(actor)
    recordLifeWorkSpend(actor, actor.drainEnergy(work.energy), now)
    workAnimation(actor, state, now, work.duration)
    const collisionBounds = node.collisionBounds
    const broken =
        work.tool === undefined ? false : wearItem(work.tool, work.wear)
    const fieldStrike = isFieldStrikeHarvest(node, operation)
    let strike: GameEventPayload | undefined
    if (fieldStrike) {
        recordFieldWorkSwing(actor, now, work.duration)
        startProfessionAction(
            actor,
            fieldProfession[node.source],
            now,
            now + work.duration
        )
        strike = fieldStrikeEvent(actor, node, complete, outputs.length > 0)
    }
    if (complete) {
        completeGatherOperation(node, operation, now)
    }
    const notice = gatherResultNotice(
        node,
        operation,
        outputs,
        complete,
        broken
    )
    setNotice(state, notice.text, notice.textMessage)
    const events = successfulGatherEvents(
        actor,
        node,
        outputs,
        notice,
        collisionBounds
    )
    if (strike !== undefined) {
        if (node.source === 'tree') {
            recordLogStrike(node, now)
        }
        if (outputs.length > 0) {
            events.push(...recordFieldYield(actor, node, now, drops))
        }
        events.push(strike)
    }
    return events
}

const fieldProfession = { tree: 'chopping', stone: 'mining' } as const

function recordGatherRefusal(
    state: PlayerAdventure,
    check: GatherInspection
): void {
    if (check.reason === undefined) {
        setAuthoredNotice(state, 'resource.workWaitOrApproach')
    } else {
        setNotice(state, check.reason, check.reasonMessage)
    }
}

export function releaseWorkLock(actor: GameCharacter): void {
    if (actor.actionLockUntil === workLocks.get(actor)) {
        actor.actionLockUntil = 0
    }
    workLocks.delete(actor)
}
export function workAnimation(
    actor: GameCharacter,
    state: PlayerAdventure,
    now: number,
    duration: number
): void {
    state.gatherAllowedAt = now + duration
    actor.setMoveInput({ x: 0, y: 0 })
    actor.clearPath()
    const prior = actor.actionLockUntil
    actor.lockAction(now, duration)
    if (actor.actionLockUntil > prior) {
        workLocks.set(actor, actor.actionLockUntil)
    }
    actor.setAnimation('attack', now, 400)
}

function gatherActorAvailable(
    actor: GameCharacter,
    node: AdventureResourceNode,
    now: number
): boolean {
    return (
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.stunUntil <= now &&
        actor.locationId === node.locationId
    )
}
