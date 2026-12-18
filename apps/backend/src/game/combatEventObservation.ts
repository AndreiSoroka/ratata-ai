import {
    authoredMessage,
    authoredRussian,
    type GameEventPayload,
    trainingAreaAt,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { canObserveRoomCharacter, usesStealthSight } from './characterSight'
import { heardActionEvent } from './combatNoise'
import type { CombatObserver } from './combatObservation'
import { knowsHerbalism } from './herbalism'
import { observedHerbItemId } from './herbObservation'
import { visibilityRadius } from './queries'
import { canHearNearbySpeech } from './socialSpeech'
import { isAmbientConversationSpeech } from './speechReceipts'
import { projectWorldSound } from './worldSound'

const dungeonSoundEvents = new Set<GameEventPayload['kind']>([
    'dungeon_fall',
    'dungeon_collapse',
    'dungeon_secret_open',
])

/** This projection never mutates the numeric domain event used by simulation services. */
export function observeCombatEvent(
    event: GameEventPayload,
    view: CombatObserver
): GameEventPayload | undefined {
    const { audienceIds } = event
    const observerId = view.observer?.id
    if (
        audienceIds !== undefined &&
        (observerId === undefined || !audienceIds.includes(observerId))
    ) {
        return undefined
    }
    const hiddenSource = hiddenActionSource(event, view)
    if (hiddenSource !== undefined) {
        return heardActionEvent(event, hiddenSource, view)
    }
    if (
        event.kind === 'heard_action' ||
        !eventCharacterVisible(event.targetId, view)
    ) {
        return undefined
    }
    return projectVisibleEvent(event, view, observerId)
}

function hiddenActionSource(
    event: GameEventPayload,
    view: CombatObserver
): GameCharacter | undefined {
    if (
        event.kind !== 'attack' &&
        event.kind !== 'cast' &&
        event.kind !== 'heard_action' &&
        !(event.kind === 'miss' && event.targetId === undefined)
    ) {
        return undefined
    }
    const source = view.getCharacter(event.actorId ?? '')
    return source !== undefined &&
        usesStealthSight(source, view.now) &&
        !eventActorVisible(event, view)
        ? source
        : undefined
}

function projectVisibleEvent(
    event: GameEventPayload,
    view: CombatObserver,
    observerId: string | undefined
): GameEventPayload | undefined {
    const { amount, ...description } = event
    const visible = {
        ...description,
        ...(amount !== undefined && amountVisible(event, view)
            ? { amount }
            : {}),
    }
    delete visible.audienceIds
    if (visible.kind === 'damage') {
        delete visible.eventId
    }
    const projected = projectObservedDetails(event, visible, view)
    if (projected !== undefined) {
        const cue = projectWorldSound(event, view)
        if (cue === undefined) {
            if (requiresAudibleCue(event, observerId)) {
                return undefined
            }
            delete projected.audioCue
        } else {
            projected.audioCue = cue
        }
    }
    return projected
}

function requiresAudibleCue(
    event: GameEventPayload,
    observerId: string | undefined
): boolean {
    return (
        dungeonSoundEvents.has(event.kind) ||
        (event.kind === 'equipment_change' &&
            event.phase === 'started' &&
            event.actorId !== observerId)
    )
}

function projectObservedDetails(
    source: GameEventPayload,
    visible: GameEventPayload,
    view: CombatObserver
): GameEventPayload | undefined {
    if (visible.itemId !== undefined) {
        visible.itemId = observedHerbItemId(
            visible.itemId,
            view.observer !== undefined && knowsHerbalism(view.observer)
        )
    }
    if (!eventActorVisible(source, view)) {
        if (requiresVisibleActor(source, view)) {
            return undefined
        }
        redactActor(visible, source.audienceIds !== undefined)
    }
    if (
        visible.kind === 'water_drink' &&
        view.observer?.exactCombatNumbers !== true
    ) {
        visible.text = authoredRussian('world.drinkObserved')
        visible.textMessage = authoredMessage('world.drinkObserved')
    }
    return isAmbientConversationSpeech(source) &&
        !heardAmbientSpeech(visible, view)
        ? undefined
        : visible
}

function heardAmbientSpeech(
    event: GameEventPayload,
    { observer, navigation, getCharacter, now }: CombatObserver
): boolean {
    const speaker = getCharacter(event.actorId ?? '')
    return (
        observer !== undefined &&
        navigation !== undefined &&
        speaker !== undefined &&
        canHearNearbySpeech(observer, speaker, navigation, now)
    )
}

function requiresVisibleActor(
    event: GameEventPayload,
    view: CombatObserver
): boolean {
    if (event.kind === 'item_equip' && event.phase === 'completed') {
        return true
    }
    const speaker =
        event.kind === 'chat'
            ? view.getCharacter(event.actorId ?? '')
            : undefined
    return speaker !== undefined && usesStealthSight(speaker, view.now)
}

function redactActor(event: GameEventPayload, privateText: boolean): void {
    delete event.actorId
    delete event.actionId
    delete event.attackGeometry
    delete event.attackOrigin
    delete event.castMode
    delete event.position
    delete event.projectile
    delete event.speakerName
    delete event.speechId
    delete event.voice
    delete event.language
    if (!privateText && event.kind !== 'chat') {
        delete event.text
        delete event.textMessage
    }
}

function eventActorVisible(
    event: GameEventPayload,
    view: CombatObserver
): boolean {
    const { actorId, locationId } = event
    if (
        actorId !== undefined &&
        locationId !== undefined &&
        view.getCharacter(actorId)?.locationId !== locationId
    ) {
        return false
    }
    return eventCharacterVisible(actorId, view)
}

function eventCharacterVisible(
    id: string | undefined,
    view: CombatObserver
): boolean {
    if (id === undefined) {
        return true
    }
    const character = view.getCharacter(id)
    return (
        character === undefined ||
        canObserveRoomCharacter(
            view.observer,
            character,
            view.navigation,
            view.now
        )
    )
}

export function observeCombatEvents(
    events: readonly GameEventPayload[],
    view: CombatObserver
): GameEventPayload[] {
    return events.flatMap((event) => {
        const projected = observeCombatEvent(event, view)
        return projected === undefined ? [] : [projected]
    })
}

function amountVisible(event: GameEventPayload, view: CombatObserver): boolean {
    if (view.observer?.exactCombatNumbers === true) {
        return true
    }
    if (event.kind === 'damage' || event.kind === 'world_damage') {
        return trainingMeasurement(event, view)
    }
    return !(
        ['heal', 'absorb', 'item_eat', 'revive'].includes(event.kind) ||
        (event.kind === 'status' && event.statusId === 'barrier')
    )
}

function trainingMeasurement(
    event: GameEventPayload,
    view: CombatObserver
): boolean {
    const observer = view.observer
    const target =
        event.targetId === undefined
            ? undefined
            : view.getCharacter(event.targetId)
    if (
        !activeObserver(observer, view) ||
        target?.trainingTarget === undefined ||
        target.locationId !== observer.locationId ||
        view.navigation === undefined
    ) {
        return false
    }
    const area = trainingAreaAt(
        view.navigation.grid.training?.areas ?? [],
        observer.locationId,
        observer.position
    )
    return (
        area?.id === target.trainingTarget.areaId &&
        Math.hypot(
            target.position.x - observer.position.x,
            target.position.y - observer.position.y
        ) <= visibilityRadius(observer, target, 240, view.now) &&
        view.navigation.hasLineOfSight(observer.position, target.position)
    )
}
function activeObserver(
    observer: GameCharacter | undefined,
    view: CombatObserver
): observer is GameCharacter {
    return (
        observer !== undefined &&
        observer.alive &&
        (observer.connected ||
            view.hasModelLease?.(observer, view.now) === true) &&
        !observer.tags.has('offline') &&
        !observer.tags.has('state.retired')
    )
}
