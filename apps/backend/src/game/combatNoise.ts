import { randomUUID } from 'node:crypto'

import {
    type AbilityId,
    COMBAT_SOUND_RADII,
    type GameEventPayload,
    type HeardAction,
    isPrayerAction,
    MOVEMENT_RULES,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { OnProjectileRelease } from './abilityContext'
import type { GameCharacter } from './character'
import { usesStealthSight } from './characterSight'
import type { CombatObserver } from './combatObservation'
import { recordCombatNoise, recordProjectileNoise } from './hearing'
import { distance } from './math'
import type { GameRoom } from './room'
import { activeSoundListener } from './worldSound'

interface ActionSound {
    effect: HeardAction['effect']
    radius: number
}

const instantSpells = new Set<AbilityId>([
    'blink',
    'dispel_magic',
    'ash_gift',
    'ash_sacrifice',
    'ash_order',
])

function actionStartSound(event: GameEventPayload): ActionSound | undefined {
    const { kind, abilityId, phase, delivery } = event
    if (kind === 'attack' && (phase === undefined || phase === 'started')) {
        if (delivery === 'melee_physical') {
            return { effect: 'attack', radius: COMBAT_SOUND_RADII.swing }
        }
        // Ash exhaustion starts with a separate cast before its launch.
        if (delivery === 'magic' && abilityId !== 'ash_exhaustion') {
            return { effect: 'magicCast', radius: COMBAT_SOUND_RADII.cast }
        }
    }
    if (startsCast(event)) {
        return {
            effect: isPrayerAction(abilityId) ? 'prayerWhisper' : 'magicCast',
            radius: COMBAT_SOUND_RADII.cast,
        }
    }
    return undefined
}

function startsCast({
    kind,
    abilityId,
    phase,
    castMode,
}: GameEventPayload): boolean {
    if (kind === 'status') {
        return abilityId === 'barrier'
    }
    if (kind !== 'cast' || abilityId === undefined) {
        return false
    }
    return (
        phase === 'started' ||
        (phase === 'completed' &&
            (castMode === 'devotion' || instantSpells.has(abilityId)))
    )
}

/** Projectile releases are recorded independently at their actual launch point. */
export function recordActionNoises(
    room: GameRoom,
    events: readonly GameEventPayload[],
    now: number
): void {
    for (const event of events) {
        const sound = actionStartSound(event)
        if (sound === undefined || event.actorId === undefined) {
            continue
        }
        const source = room.getCharacter(event.actorId)
        if (source !== undefined) {
            recordCombatNoise(room, source, source.position, now, sound.radius)
        }
    }
}

/** Fireballs and ash have a simulated flight, without the arrow/spark release event. */
export function magicReleaseNoise(
    room: GameRoom,
    now: number
): OnProjectileRelease {
    return (actor, origin) => {
        recordProjectileNoise(room, actor, origin, now)
        if (usesStealthSight(actor, now)) {
            room.publishEvents([
                {
                    kind: 'heard_action',
                    actorId: actor.id,
                    position: { ...origin },
                },
            ])
        }
    }
}

const receipts = new WeakMap<GameEventPayload, WeakMap<GameCharacter, string>>()

function soundReceipt(
    event: GameEventPayload,
    observer: GameCharacter
): string {
    let ids = receipts.get(event)
    if (ids === undefined) {
        ids = new WeakMap()
        receipts.set(event, ids)
    }
    const previous = ids.get(observer)
    if (previous !== undefined) {
        return previous
    }
    const id = `heard-action:${randomUUID()}`
    ids.set(observer, id)
    return id
}

function heardSound(
    event: GameEventPayload,
    source: GameCharacter
): (ActionSound & { origin: Vector2 }) | undefined {
    if (event.kind === 'heard_action') {
        return {
            effect: 'sparkFlight',
            radius: COMBAT_SOUND_RADII.projectile,
            origin: event.position ?? source.position,
        }
    }
    if (
        event.kind === 'attack' &&
        event.phase === 'completed' &&
        event.projectile !== undefined
    ) {
        return {
            effect: event.delivery === 'magic' ? 'sparkFlight' : 'attack',
            radius: COMBAT_SOUND_RADII.projectile,
            origin: event.projectile.origin,
        }
    }
    const sound = actionStartSound(event)
    return sound === undefined
        ? undefined
        : { ...sound, origin: source.position }
}

/** Construct a fresh anonymous event. Never serialize the hidden combat action. */
export function heardActionEvent(
    event: GameEventPayload,
    source: GameCharacter,
    { observer, navigation }: CombatObserver
): GameEventPayload | undefined {
    if (
        !activeSoundListener(observer) ||
        observer.locationId !== source.locationId ||
        (event.locationId ?? source.locationId) !== source.locationId ||
        navigation === undefined
    ) {
        return undefined
    }
    const sound = heardSound(event, source)
    if (sound === undefined) {
        return undefined
    }

    const { origin } = sound
    const range = distance(observer.position, origin)
    if (range > sound.radius) {
        return undefined
    }
    const clear = navigation.hasLineOfSight(observer.position, origin)
    if (
        !clear &&
        range > sound.radius * MOVEMENT_RULES.occludedNoiseMultiplier
    ) {
        return undefined
    }
    return anonymousEvent(
        soundReceipt(event, observer),
        source.locationId,
        sound,
        origin.x - observer.position.x,
        range,
        clear
    )
}

function anonymousEvent(
    id: string,
    locationId: string,
    sound: ActionSound,
    dx: number,
    range: number,
    clear: boolean
): GameEventPayload {
    return {
        kind: 'heard_action',
        heardAction: {
            id,
            effect: sound.effect,
            locationId,
            side: Math.abs(dx) <= range / 3 ? 0 : dx < 0 ? -1 : 1,
            faint: !clear || range > sound.radius / 2,
        },
    }
}
