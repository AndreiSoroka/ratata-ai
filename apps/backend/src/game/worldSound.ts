import {
    type EquipmentChangeSnapshot,
    type GameEventPayload,
    interactionApproachPoints,
    type Vector2,
    WORLD_SOUND_RADII,
    type WorldAudioCue,
    type WorldObjectBounds,
    type WorldSoundEffect,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { canObserveRoomCharacter } from './characterSight'
import type { CombatObserver } from './combatObservation'
import { distance } from './math'

interface SoundSource {
    sourceActorId?: string
    sourceBounds?: WorldObjectBounds
    personalFor?: string
}

interface WorldSound {
    cue: WorldAudioCue
    source: SoundSource
}

// Domain events remain usable by simulation and AI without carrying wire-only audio.
const sounds = new WeakMap<GameEventPayload, WorldSound>()
let sequence = 0

export function withWorldSound<Event extends GameEventPayload>(
    event: Event,
    effect: WorldSoundEffect,
    locationId: string,
    position: Vector2,
    source: SoundSource = {}
): Event {
    sounds.set(event, {
        cue: {
            id: `world-sound:${String(++sequence)}`,
            effect,
            locationId,
            position: { ...position },
        },
        source: {
            ...source,
            ...(source.sourceBounds === undefined
                ? {}
                : { sourceBounds: { ...source.sourceBounds } }),
        },
    })
    return event
}

export function equipmentChangeSound(
    actor: GameCharacter,
    change: EquipmentChangeSnapshot,
    durationMs: number
): GameEventPayload {
    const cloth = change.slot === 'body' || change.slot === 'boots'
    return withWorldSound(
        {
            kind: 'equipment_change',
            phase: 'started',
            actionId: change.id,
            actorId: actor.id,
            durationMs,
        },
        cloth ? 'equip_cloth' : 'equip_metal',
        actor.locationId,
        actor.position,
        { sourceActorId: actor.id }
    )
}

export function projectWorldSound(
    event: GameEventPayload,
    view: CombatObserver
): WorldAudioCue | undefined {
    const sound = sounds.get(event)
    const listener = view.observer
    if (sound === undefined || listener === undefined) {
        return undefined
    }
    const { cue, source } = sound
    if (source.personalFor !== undefined) {
        return isPersonalSoundListener(event, listener, source.personalFor)
            ? cue
            : undefined
    }
    return projectSpatialSound(event, sound, listener, view)
}

function projectSpatialSound(
    event: GameEventPayload,
    { cue, source }: WorldSound,
    listener: GameCharacter,
    view: CombatObserver
): WorldAudioCue | undefined {
    if (
        !activeSoundListener(listener) ||
        event.audienceIds?.includes(listener.id) === false ||
        listener.locationId !== cue.locationId ||
        distance(listener.position, cue.position) >=
            WORLD_SOUND_RADII[cue.effect] ||
        !sourceActorVisible(
            source.sourceActorId,
            cue.locationId,
            listener,
            view
        )
    ) {
        return undefined
    }
    const endpoint = acousticEndpoint(listener.position, cue, source)
    return view.navigation?.hasLineOfSight(listener.position, endpoint) ===
        false
        ? { ...cue, obstructed: true }
        : cue
}

function isPersonalSoundListener(
    event: GameEventPayload,
    listener: GameCharacter,
    personalFor: string
): boolean {
    return (
        listener.id === personalFor &&
        listener.connected &&
        !listener.tags.has('offline') &&
        event.audienceIds?.includes(listener.id) === true
    )
}

export function activeSoundListener(
    listener: GameCharacter | undefined
): listener is GameCharacter {
    return (
        listener?.alive === true &&
        listener.connected &&
        !listener.tags.has('offline') &&
        !listener.tags.has('state.retired')
    )
}

function sourceActorVisible(
    id: string | undefined,
    locationId: string,
    listener: GameCharacter,
    view: CombatObserver
): boolean {
    if (id === undefined || id === listener.id) {
        return true
    }
    const actor = view.getCharacter(id)
    return (
        actor?.locationId === locationId &&
        canObserveRoomCharacter(listener, actor, view.navigation, view.now)
    )
}

function acousticEndpoint(
    listener: Vector2,
    cue: WorldAudioCue,
    { sourceBounds }: SoundSource
): Vector2 {
    if (sourceBounds === undefined) {
        return cue.position
    }
    const { x, y, width, height } = sourceBounds
    if (
        listener.x >= x &&
        listener.x < x + width &&
        listener.y >= y &&
        listener.y < y + height
    ) {
        return listener
    }
    return (
        interactionApproachPoints(listener, [sourceBounds])[0] ?? cue.position
    )
}
