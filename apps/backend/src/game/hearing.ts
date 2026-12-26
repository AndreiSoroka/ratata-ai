import {
    COMBAT_SOUND_RADII,
    type HeardFootstepSnapshot,
    MOVEMENT_RULES,
    type Vector2,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { canObserveRoomCharacter, usesStealthSight } from './characterSight'
import { canTargetByFaction, isWildSkeleton } from './factions'
import { distance } from './math'
import type { MovementNoise } from './movementNoise'
import type { NavigationService } from './navigation'
import type { GameRoom } from './room'
import { undeadHearingMultiplier } from './undeadTactics'

type AudibleNoise = Omit<MovementNoise, 'surface'>
type HearingKind = 'movement' | 'combat'

interface HeardNoise extends AudibleNoise {
    listenerLife: number
}

const heardByRoom: Record<
    HearingKind,
    WeakMap<GameRoom, WeakMap<GameCharacter, HeardNoise>>
> = { combat: new WeakMap(), movement: new WeakMap() }
const playerHearingByRoom = new WeakMap<
    GameRoom,
    WeakMap<GameCharacter, PlayerHearing>
>()
const maxHeardFootsteps = 4
const footstepCellSize = 32
const footstepIntervalMs = 900

interface HeardFootstep {
    source: GameCharacter
    locationId: string
    snapshot: HeardFootstepSnapshot
}

interface PlayerHearing {
    nextId: number
    footsteps: HeardFootstep[]
    lastMarkerAt: WeakMap<GameCharacter, number>
}

/** Capture who actually hears a sound now; later investigation never reads the source position. */
export function recordMovementNoise(
    room: GameRoom,
    noise: MovementNoise,
    characters: Iterable<GameCharacter>
): void {
    const source = room.getCharacter(noise.actorId)
    if (!activeSource(source, noise.locationId)) {
        return
    }
    const sneaking = usesStealthSight(source, noise.emittedAt)
    for (const listener of characters) {
        recordHeardNoise(room, listener, source, noise, 'movement')
        if (
            sneaking &&
            listener !== source &&
            activePlayer(listener, noise.locationId)
        ) {
            recordPlayerFootstep(room, listener, source, noise)
        }
    }
}

export function recordProjectileNoise(
    room: GameRoom,
    source: GameCharacter,
    origin: Vector2,
    now: number
): void {
    recordCombatNoise(room, source, origin, now, COMBAT_SOUND_RADII.projectile)
}

export function recordCombatNoise(
    room: GameRoom,
    source: GameCharacter,
    origin: Vector2,
    now: number,
    radius: number
): void {
    if (!activeSource(source, source.locationId)) {
        return
    }
    const noise: AudibleNoise = {
        actorId: source.id,
        emittedAt: now,
        locationId: source.locationId,
        position: origin,
        radius,
    }
    for (const listener of room.charactersFor(source)) {
        if (listener.archetype === 'skeleton') {
            recordHeardNoise(room, listener, source, noise, 'combat')
        }
    }
}

function recordHeardNoise(
    room: GameRoom,
    listener: GameCharacter,
    source: GameCharacter,
    noise: AudibleNoise,
    kind: HearingKind
): void {
    if (!canHear(listener, source, noise, room, kind)) {
        return
    }
    const byListener =
        heardByRoom[kind].get(room) ?? new WeakMap<GameCharacter, HeardNoise>()
    heardByRoom[kind].set(room, byListener)
    byListener.set(listener, {
        ...noise,
        position: { ...noise.position },
        listenerLife: listener.deathSequence,
    })
}

export function heardFootsteps(
    room: GameRoom,
    listener: GameCharacter,
    now: number
): HeardFootstepSnapshot[] {
    const hearing = playerHearingByRoom.get(room)?.get(listener)
    if (hearing === undefined) {
        return []
    }
    if (!activePlayer(listener, listener.locationId)) {
        hearing.footsteps = []
        return []
    }
    const navigation = room.navigationFor(listener)
    hearing.footsteps = hearing.footsteps.filter(
        ({ source, locationId, snapshot }) =>
            snapshot.expiresAt > now &&
            listener.locationId === locationId &&
            activeSource(source, locationId) &&
            !canObserveRoomCharacter(listener, source, navigation, now)
    )
    return hearing.footsteps.map(({ snapshot }) => ({
        ...snapshot,
        position: { ...snapshot.position },
    }))
}

function recordPlayerFootstep(
    room: GameRoom,
    listener: GameCharacter,
    source: GameCharacter,
    noise: MovementNoise
): void {
    const navigation = room.navigationFor(listener)
    const radius =
        MOVEMENT_RULES.playerFootstepHearingRadius *
        Math.sqrt(noise.radius / MOVEMENT_RULES.walkingNoiseRadius) *
        (noise.footstepRadiusMultiplier ?? 1)
    const range = distance(listener.position, noise.position)
    if (
        range > radius ||
        range > radius * occlusionMultiplier(listener, noise, navigation) ||
        canObserveRoomCharacter(listener, source, navigation, noise.emittedAt)
    ) {
        return
    }
    const byListener =
        playerHearingByRoom.get(room) ??
        new WeakMap<GameCharacter, PlayerHearing>()
    playerHearingByRoom.set(room, byListener)
    const hearing = byListener.get(listener) ?? {
        nextId: 1,
        footsteps: [],
        lastMarkerAt: new WeakMap<GameCharacter, number>(),
    }
    byListener.set(listener, hearing)
    if (
        noise.emittedAt - (hearing.lastMarkerAt.get(source) ?? -Infinity) <
        footstepIntervalMs
    ) {
        return
    }
    hearing.lastMarkerAt.set(source, noise.emittedAt)
    hearing.footsteps.push({
        source,
        locationId: noise.locationId,
        snapshot: {
            id: hearing.nextId++,
            position: {
                x: footstepCellCenter(noise.position.x),
                y: footstepCellCenter(noise.position.y),
            },
            expiresAt: noise.emittedAt + MOVEMENT_RULES.heardFootstepMs,
        },
    })
    hearing.footsteps = hearing.footsteps.slice(-maxHeardFootsteps)
}

function footstepCellCenter(coordinate: number): number {
    return (
        Math.floor(coordinate / footstepCellSize) * footstepCellSize +
        footstepCellSize / 2
    )
}

export function lastHeardPoint(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): Vector2 | undefined {
    const noise = lastHeardNoise(actor, room, now, 'movement')
    return noise === undefined ? undefined : { ...noise.position }
}

export function lastHeardCombatNoise(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): Pick<HeardNoise, 'position' | 'emittedAt'> | undefined {
    const noise = lastHeardNoise(actor, room, now, 'combat')
    return noise === undefined
        ? undefined
        : { position: { ...noise.position }, emittedAt: noise.emittedAt }
}

function lastHeardNoise(
    actor: GameCharacter,
    room: GameRoom,
    now: number,
    kind: HearingKind
): HeardNoise | undefined {
    const memory = heardByRoom[kind].get(room)
    const noise = memory?.get(actor)
    if (noise === undefined) {
        return undefined
    }
    const source = room.getCharacter(noise.actorId)
    if (
        !activeSource(actor, noise.locationId) ||
        (kind === 'movement' && !activeSource(source, noise.locationId)) ||
        (kind === 'combat' && actor.deathSequence !== noise.listenerLife) ||
        (source !== undefined && !investigates(actor, source, now)) ||
        now - noise.emittedAt >= MOVEMENT_RULES.investigationMs
    ) {
        memory?.delete(actor)
        return undefined
    }
    return noise
}

function investigates(mob: GameCharacter, source: GameCharacter, now: number) {
    // Footsteps alone cannot lure the pack towards a wild skeleton.
    return (
        canTargetByFaction(mob, source, now) &&
        (mob.archetype !== 'wolf' ||
            (!isWildSkeleton(source) &&
                (source.archetype !== 'hare' || satietyNeedsFood(mob))))
    )
}

function canHear(
    listener: GameCharacter,
    source: GameCharacter,
    noise: AudibleNoise,
    room: GameRoom,
    kind: HearingKind
): boolean {
    if (
        !activeSource(listener, noise.locationId) ||
        !investigates(listener, source, noise.emittedAt) ||
        distance(listener.spawnPosition, noise.position) >
            WILDERNESS_AGGRO_POLICY.spawnLeashRadius
    ) {
        return false
    }
    return (
        distance(listener.position, noise.position) <=
        noise.radius *
            (noise.footstepRadiusMultiplier ?? 1) *
            occlusionMultiplier(listener, noise, room.navigationFor(listener)) *
            (kind === 'movement'
                ? undeadHearingMultiplier(listener, source)
                : 1)
    )
}

function occlusionMultiplier(
    listener: GameCharacter,
    noise: AudibleNoise,
    navigation: NavigationService
): number {
    return navigation.hasLineOfSight(listener.position, noise.position)
        ? 1
        : MOVEMENT_RULES.occludedNoiseMultiplier
}

function activePlayer(character: GameCharacter, locationId: string): boolean {
    return (
        character.controllerKind === 'network_player' &&
        character.connected &&
        !character.tags.has('state.retired') &&
        activeSource(character, locationId)
    )
}

function activeSource(
    character: GameCharacter | undefined,
    locationId: string
): character is GameCharacter {
    return (
        character !== undefined &&
        character.alive &&
        !character.tags.has('offline') &&
        character.locationId === locationId
    )
}
