import { type Vector2, WORLD_DIRECTIONS } from '@my-game-ratata/contracts'

import { findCartFrontApproach } from '../game/cartApproach'
import type { GameCharacter } from '../game/character'
import { cancelCharacterControl } from '../game/characterControl'
import type { CompanionService } from '../game/companions'
import { distance } from '../game/math'
import { regionalCartExit } from '../game/regionalNavigation'
import type { GameRoom } from '../game/room'
import { canReachCartSide, parkCart, type WorldCart } from '../game/worldCart'
import { visibleCart } from './cartTaskConsent'
import { followWithCart } from './cartTaskFollow'
import type { NpcGuideGoal } from './guideTargets'
import type { NpcAiActorState } from './runtimeState'
const stalledMs = 12_000
const planIntervalMs = 400

export interface NpcCartTask {
    requesterId: string
    cartId: string
    mode: 'follow' | 'deliver'
    goal: NpcGuideGoal | undefined
    attached: WorldCart | undefined
    lastPosition: Vector2
    lastLocationId: string
    lastProgressAt: number
    planAt: number
    destination: Vector2 | undefined
}

export function stopNpcCart(state: NpcAiActorState): void {
    const actor = state.actor
    const task = state.cartTask
    if (actor !== undefined && task !== undefined) {
        cancelCharacterControl(actor)
        if (task.attached !== undefined && actor.cart === task.attached) {
            parkCart(actor)
        }
    }
    state.cartTask = undefined
}

export function advanceNpcCart(
    room: GameRoom,
    companions: CompanionService,
    state: NpcAiActorState,
    actor: GameCharacter,
    now: number
): string | undefined {
    const task = state.cartTask
    if (task === undefined) {
        return
    }
    const requester = room.getCharacter(task.requesterId)
    if (
        requester?.connected !== true ||
        !requester.alive ||
        state.token === undefined
    ) {
        return 'Проситель недоступен. Тележка оставлена на месте.'
    }
    if (task.attached !== undefined && actor.cart !== task.attached) {
        return 'Буксировка прервалась. Тележка оставлена на месте.'
    }
    recordCartProgress(actor, task, now)
    if (task.attached === undefined) {
        return approachNpcCart(room, companions, state, actor, task, now)
    }
    return task.mode === 'follow'
        ? followWithCart(room, actor, requester, task, now, state.config.role)
        : deliverCart(room, companions, state, actor, task, now)
}

function recordCartProgress(
    actor: GameCharacter,
    task: NpcCartTask,
    now: number
): void {
    if (
        actor.locationId !== task.lastLocationId ||
        distance(actor.position, task.lastPosition) > 1
    ) {
        if (actor.locationId !== task.lastLocationId) {
            task.destination = undefined
        }
        task.lastLocationId = actor.locationId
        task.lastPosition = { ...actor.position }
        task.lastProgressAt = now
    }
}

function approachNpcCart(
    room: GameRoom,
    companions: CompanionService,
    state: NpcAiActorState,
    actor: GameCharacter,
    task: NpcCartTask,
    now: number
): string | undefined {
    const cart = visibleCart(room, actor, task.cartId)
    if (cart?.carrierId !== undefined) {
        return 'Тележка уже занята.'
    }
    const navigation = room.navigationFor(actor)
    if (
        cart !== undefined &&
        canReachCartSide(actor, cart, navigation, 'front')
    ) {
        const message = {
            type: 'cart_control',
            cartId: cart.id,
            action: 'attach',
        } as const
        const result = room.cartActions.handle(actor, message, now)
        if (!result.accepted || actor.cart === undefined) {
            return result.error ?? 'Тележку взять не удалось.'
        }
        room.publishEvents(result.events)
        task.attached = actor.cart
        task.destination = undefined
        task.lastProgressAt = now
        task.planAt = now
        return
    }
    if (now - task.lastProgressAt >= stalledMs) {
        return 'К ручкам тележки не пройти.'
    }
    if (now < task.planAt) {
        return
    }
    const target =
        cart === undefined
            ? task.destination
            : findCartFrontApproach(actor, cart, navigation)
    moveCartTask(room, companions, state, actor, task, now, target)
    return undefined
}

function deliverCart(
    room: GameRoom,
    companions: CompanionService,
    state: NpcAiActorState,
    actor: GameCharacter,
    task: NpcCartTask,
    now: number
): string | undefined {
    const goal = task.goal
    const cart = task.attached
    if (goal === undefined || cart === undefined) {
        return 'Место доставки недоступно.'
    }
    const navigation = room.navigationFor(actor)
    const sameLocation = actor.locationId === goal.locationId
    if (
        sameLocation &&
        (goal.position === undefined ||
            distance(cart.position, goal.position) <=
                navigation.grid.tileWidth * 1.5)
    ) {
        return 'arrived'
    }
    if (now - task.lastProgressAt >= stalledMs) {
        return 'К месту доставки не проехать. Тележка оставлена на месте.'
    }
    if (now < task.planAt) {
        return
    }
    if (sameLocation) {
        moveCartTask(room, companions, state, actor, task, now, goal.position)
    } else {
        crossRoadWithCart(
            room,
            companions,
            state,
            actor,
            task,
            now,
            goal.locationId
        )
    }
    return undefined
}

function crossRoadWithCart(
    room: GameRoom,
    companions: CompanionService,
    state: NpcAiActorState,
    actor: GameCharacter,
    task: NpcCartTask,
    now: number,
    locationId: string
): void {
    const exit = regionalCartExit(actor, locationId, room)
    if (exit === undefined) {
        task.planAt = now + planIntervalMs
        return
    }
    if (distance(actor.position, exit.point) <= 1) {
        task.planAt = now + planIntervalMs
        const reply = companions.decide(
            actor,
            { type: 'move', axis: WORLD_DIRECTIONS[exit.direction] },
            room,
            now,
            state.token
        )
        room.publishEvents(reply.events)
        return
    }
    moveCartTask(room, companions, state, actor, task, now, exit.point)
}

function moveCartTask(
    room: GameRoom,
    companions: CompanionService,
    state: NpcAiActorState,
    actor: GameCharacter,
    task: NpcCartTask,
    now: number,
    target: Vector2 | undefined
): void {
    task.planAt = now + planIntervalMs
    if (target === undefined) {
        return
    }
    if (
        task.destination !== undefined &&
        distance(task.destination, target) <= 1 &&
        actor.nextPathPoint() !== undefined
    ) {
        return
    }
    const reply = companions.decide(
        actor,
        { type: 'move_to', target },
        room,
        now,
        state.token
    )
    if (reply.accepted) {
        task.destination = target
    }
    room.publishEvents(reply.events)
}
