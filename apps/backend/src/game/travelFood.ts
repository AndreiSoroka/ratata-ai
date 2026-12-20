import { APPLE_HARVEST } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood, usesSatiety } from './characterHunger'
import {
    keepWalking,
    pickupApple,
    shakeForagedApple,
    startWalk,
    stopWalk,
    type Walk,
} from './cityForagingRoute'
import { distance } from './math'
import { NPC_OBSERVATION_RADIUS } from './queries'
import type { GameRoom } from './room'
import { slimeFeedingFor } from './roomSlimeFeeding'
import { canPerformSkillAction } from './skillProgression'
import { travelFoodRules as rules } from './travelFoodRules'
import {
    appleInReach,
    type AppleTarget,
    findTravelApple,
    travelAppleCount,
} from './travelFoodTargets'
import { eatTravelMeal, isFollowingCompanion } from './travelMeals'

interface FoodTrip {
    target: AppleTarget
    walk?: Walk
    locationId: string
    deathSequence: number
    leaderId: string | undefined
    revision: number | undefined
    deadline: number
    shakeUntil?: number
}

const trips = new WeakMap<GameCharacter, FoodTrip>()
const searchAt = new WeakMap<GameCharacter, number>()
const damageSeen = new WeakMap<GameCharacter, number>()

// Shots from beyond sight and periodic damage can interrupt a trip without a visible enemy.
function observeDamage(actor: GameCharacter, now: number): void {
    const previous = damageSeen.get(actor)
    if (previous === actor.combat.hpDamageSequence) {
        return
    }
    damageSeen.set(actor, actor.combat.hpDamageSequence)
    if (previous !== undefined) {
        interruptTravelFood(actor)
        searchAt.set(actor, now + rules.afterDamageMs)
    }
}

export function interruptTravelFood(actor: GameCharacter): void {
    const trip = trips.get(actor)
    if (trip !== undefined) {
        stopWalk(actor, trip)
        trips.delete(actor)
    }
}

function mayForage(
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    leader?: GameCharacter
): boolean {
    if (
        !usesSatiety(actor) ||
        actor.cart !== undefined ||
        actor.pendingAttack !== undefined ||
        actor.stunUntil > now ||
        actor.movement.dashUntil > now ||
        actor.interruptWork !== undefined
    ) {
        return false
    }
    // Savva's controller has already checked his own threats and priorities.
    if (leader === undefined) {
        return satietyNeedsFood(actor)
    }
    return (
        isFollowingCompanion(actor) &&
        leader.locationId === actor.locationId &&
        room.findVisibleTarget(actor, NPC_OBSERVATION_RADIUS, now) === undefined
    )
}

function currentTrip(
    actor: GameCharacter,
    trip: FoodTrip,
    now: number,
    separation: number,
    leader?: GameCharacter
) {
    return (
        separation <= rules.abandonBeyondTiles &&
        trip.deadline > now &&
        trip.locationId === actor.locationId &&
        trip.deathSequence === actor.deathSequence &&
        trip.leaderId === leader?.id &&
        trip.revision === actor.soul.companion?.controlRevision
    )
}

export function advanceTravelFood(
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    leader?: GameCharacter
): boolean {
    observeDamage(actor, now)
    if (!mayForage(actor, room, now, leader)) {
        interruptTravelFood(actor)
        return false
    }
    const trip = trips.get(actor)
    const separation =
        leader === undefined
            ? 0
            : distance(actor.position, leader.position) /
              room.navigationFor(actor).grid.tileWidth
    if (
        trip !== undefined &&
        !currentTrip(actor, trip, now, separation, leader)
    ) {
        interruptTravelFood(actor)
        searchAt.set(actor, now + rules.searchMs)
        return false
    }
    if (!canPerformSkillAction(actor, now)) {
        if (trip?.shakeUntil !== undefined && now < trip.shakeUntil) {
            return true
        }
        interruptTravelFood(actor)
        return false
    }
    if (eatTravelMeal(actor, room, now)) {
        interruptTravelFood(actor)
        return true
    }
    if (trip !== undefined) {
        return advanceTrip(actor, room, trip, now)
    }

    return seekFood(actor, room, now, separation, leader)
}

function seekFood(
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    separation: number,
    leader?: GameCharacter
): boolean {
    // Keep Kaplya's usual corpse and herb meals ahead of gathering a spare supply.
    const slime =
        actor.archetype === 'slime' ? slimeFeedingFor(room) : undefined
    const hungry = satietyNeedsFood(actor)
    if (!hungry && slime?.seek(actor, now) === true) {
        return true
    }
    if (
        separation <= rules.startWithinTiles &&
        now >= (searchAt.get(actor) ?? 0) &&
        startTrip(actor, room, now, leader)
    ) {
        return true
    }
    return hungry && slime?.seek(actor, now) === true
}

function startTrip(
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    leader?: GameCharacter
) {
    const stock = travelAppleCount(actor, room.realNow())
    const detour = stock < rules.detourBelow
    searchAt.set(actor, now + (detour ? rules.searchMs : rules.nearbySearchMs))
    const candidate = findTravelApple(actor, room, stock, detour)
    if (candidate === undefined) {
        return false
    }
    const trip: FoodTrip = {
        target: candidate.target,
        locationId: actor.locationId,
        deathSequence: actor.deathSequence,
        leaderId: leader?.id,
        revision: actor.soul.companion?.controlRevision,
        deadline: now + rules.tripMs,
    }
    if (
        candidate.path.length > 0 &&
        !startWalk(actor, candidate.path, trip, now)
    ) {
        return false
    }
    trips.set(actor, trip)
    return advanceTrip(actor, room, trip, now)
}

function advanceTrip(
    actor: GameCharacter,
    room: GameRoom,
    trip: FoodTrip,
    now: number
) {
    const stock = travelAppleCount(actor, room.realNow())
    const inReach = appleInReach(actor, room, trip.target, stock)
    if (
        inReach === false &&
        stock < rules.detourBelow &&
        keepWalking(actor, trip.walk, now)
    ) {
        return true
    }
    stopWalk(actor, trip)
    if (
        inReach === true &&
        trip.target.kind === 'tree' &&
        now + APPLE_HARVEST.durationMs < trip.deadline
    ) {
        const id = shakeForagedApple(actor, trip.target.id, room, now)
        if (id !== undefined) {
            trip.target = { kind: 'item', id }
            trip.shakeUntil = actor.actionLockUntil
            return true
        }
    }
    trips.delete(actor)
    searchAt.set(
        actor,
        now +
            (stock < rules.detourBelow ? rules.searchMs : rules.nearbySearchMs)
    )
    if (
        inReach !== true ||
        trip.target.kind !== 'item' ||
        !pickupApple(actor, room, trip.target.id, now)
    ) {
        return false
    }
    // The picked stack may have merged. Resolve the actual free portion again.
    eatTravelMeal(actor, room, now)
    return true
}
