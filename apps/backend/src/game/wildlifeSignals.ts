import {
    type GameEventPayload,
    type Vector2,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { visibilityRadius } from './characterSight'
import { isWildSkeleton } from './factions'
import { distance } from './math'
import type { NavigationService } from './navigation'
import type { GameRoom } from './room'
import { wildlifeBehavior as rules, wildWolf } from './wildlifeBehavior'

export interface PackCall {
    locationId: string
    targetId: string
    targetLife: number
    prey: boolean
    defense?: true
    point: Vector2
    until: number
}

export function sees(
    observer: GameCharacter,
    target: GameCharacter,
    navigation: NavigationService,
    now: number,
    radius: number = WILDERNESS_AGGRO_POLICY.sightRadius
) {
    return (
        distance(observer.position, target.position) <=
            visibilityRadius(observer, target, radius, now) &&
        navigation.hasLineOfSight(observer.position, target.position)
    )
}

export function heard(
    scout: GameCharacter,
    wolf: GameCharacter,
    navigation: NavigationService
) {
    return (
        scout.locationId === wolf.locationId &&
        scout.spawnLocationId === wolf.spawnLocationId &&
        Math.hypot(
            (wolf.position.x - scout.position.x) / navigation.grid.tileWidth,
            (wolf.position.y - scout.position.y) / navigation.grid.tileHeight
        ) <= rules.callTiles
    )
}

const defenses = new WeakMap<GameCharacter, PackCall>()

/** A fatal hit still alerts packmates within range at the instant of impact. */
function alertWolfPack(
    room: GameRoom,
    hit: GameEventPayload,
    now: number
): void {
    const victim = room.getCharacter(hit.targetId ?? '')
    if (victim?.archetype !== 'wolf') {
        return
    }
    const attacker = room.getCharacter(hit.actorId ?? '')
    if (
        attacker === undefined ||
        !isWildSkeleton(attacker) ||
        victim.locationId !== attacker.locationId
    ) {
        return
    }
    const navigation = room.navigationFor(victim)
    const witness = sees(victim, attacker, navigation, now)
    const call: PackCall = {
        locationId: victim.locationId,
        targetId: attacker.id,
        targetLife: attacker.deathSequence,
        prey: false,
        defense: true,
        point: { ...(witness ? attacker : victim).position },
        until: now + rules.callDurationMs,
    }
    for (const wolf of room.charactersFor(victim)) {
        if (wildWolf(wolf) && heard(victim, wolf, navigation)) {
            defenses.set(wolf, call)
        }
    }
}

export function observeWolfHits(
    room: GameRoom,
    hits: readonly GameEventPayload[],
    events: readonly GameEventPayload[],
    now: number
): void {
    // Damage receipts are deduplicated by the room. A fully absorbed hit has no such event.
    for (const hit of hits) {
        alertWolfPack(room, hit, now)
    }
    for (const event of events) {
        if (event.kind === 'absorb' && (event.amount ?? 0) > 0) {
            alertWolfPack(room, event, now)
        }
    }
}

export function packDefense(
    wolf: GameCharacter,
    skeletons: GameCharacter[],
    navigation: NavigationService,
    now: number
) {
    const call = defenses.get(wolf)
    if (call === undefined) {
        return undefined
    }
    const attacker = skeletons.find(
        (actor) =>
            actor.id === call.targetId &&
            actor.deathSequence === call.targetLife
    )
    if (
        attacker === undefined ||
        call.locationId !== wolf.locationId ||
        now >= call.until
    ) {
        defenses.delete(wolf)
        return undefined
    }
    if (!sees(wolf, attacker, navigation, now)) {
        return { visible: undefined, call }
    }
    // A witness can refresh its own memory, never another listener's.
    const seen = {
        ...call,
        point: { ...attacker.position },
        until: now + rules.callDurationMs,
    }
    defenses.set(wolf, seen)
    return { visible: attacker, call: seen }
}
