import {
    ASTRAL_SATIETY_STAR,
    authoredPhrase,
    type GameEventPayload,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { applyCharacterDamage } from './characterDamage'
import { hasStar } from './constellationActivity'
import { environmentalDeathEvent } from './damageEvents'
import { distance } from './math'
import { privateNoticeEvent } from './notices'
import type { GameRoom } from './room'

const pointMs = SATIETY_DURATION_MS / MAX_SATIETY
const astralRangeTiles = 5
const revivalFloor = 30

type HungerWorld = Pick<GameRoom, 'charactersFor' | 'navigationFor'>
const clocks = new WeakMap<GameCharacter, { at: number; protected: boolean }>()

export function usesSatiety(actor: GameCharacter): boolean {
    return actor.creatureType !== 'undead' && actor.trainingTarget === undefined
}

export function satietyPoints(actor: GameCharacter): number {
    return actor.satietyReserveMs === 0
        ? 0
        : Math.max(1, Math.floor(actor.satietyReserveMs / pointMs))
}

export function satietyNeedsFood(
    actor: GameCharacter,
    threshold = 25
): boolean {
    return (
        canHunger(actor) &&
        actor.satietyReserveMs > 0 &&
        actor.satietyReserveMs <= threshold * pointMs &&
        clocks.get(actor)?.protected !== true
    )
}

export function canRestoreSatiety(actor: GameCharacter): boolean {
    return (
        canHunger(actor) &&
        actor.satietyReserveMs > 0 &&
        actor.satietyReserveMs < SATIETY_DURATION_MS
    )
}

export function restoreSatiety(actor: GameCharacter, points: number): boolean {
    if (points <= 0 || !canRestoreSatiety(actor)) {
        return false
    }
    actor.satietyReserveMs = Math.min(
        SATIETY_DURATION_MS,
        actor.satietyReserveMs + points * pointMs
    )
    return true
}

export function restoreLifeSatiety(
    actor: GameCharacter,
    atSpawn: boolean
): void {
    actor.satietyReserveMs = atSpawn
        ? SATIETY_DURATION_MS
        : Math.max(actor.satietyReserveMs, revivalFloor * pointMs)
    clocks.delete(actor)
}

/** Charges the full logical interval using the protection sampled at its start. */
export function advanceCharacterSatiety(
    actor: GameCharacter,
    now: number,
    world: HungerWorld
): GameEventPayload[] {
    const previous = clocks.get(actor)
    const at = Math.max(now, previous?.at ?? Math.min(now, actor.lifeStartedAt))
    if (!canHunger(actor)) {
        if (usesSatiety(actor)) {
            clocks.set(actor, { at, protected: false })
        }
        return []
    }
    const clock = previous ?? {
        at: Math.min(now, actor.lifeStartedAt),
        protected: hasAstralProtection(actor, world),
    }
    if (!clock.protected) {
        actor.satietyReserveMs = Math.max(
            0,
            actor.satietyReserveMs - (at - clock.at)
        )
    }
    clock.at = at
    clocks.set(actor, clock)
    if (actor.satietyReserveMs > 0) {
        return []
    }
    applyCharacterDamage(actor, actor.hp, now, 'periodic')
    const death = environmentalDeathEvent(actor, now)
    const { text, textMessage } = authoredPhrase('combat.starved')
    return [death, privateNoticeEvent(actor.id, text, textMessage)]
}

export function refreshAstralSatiety(
    actor: GameCharacter,
    world: HungerWorld
): void {
    const clock = clocks.get(actor)
    if (clock !== undefined) {
        clock.protected = hasAstralProtection(actor, world)
    }
}

function canHunger(actor: GameCharacter): boolean {
    return (
        usesSatiety(actor) &&
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired')
    )
}

function hasAstralProtection(
    actor: GameCharacter,
    world: HungerWorld
): boolean {
    if (!canHunger(actor) || !hasStar(actor, ASTRAL_SATIETY_STAR)) {
        return false
    }
    const range = world.navigationFor(actor).grid.tileWidth * astralRangeTiles
    return world
        .charactersFor(actor)
        .some(
            (candidate) =>
                candidate.archetype === 'skeleton' &&
                candidate.creatureType === 'undead' &&
                candidate.alive &&
                candidate.trainingTarget === undefined &&
                !candidate.tags.has('offline') &&
                !candidate.tags.has('state.retired') &&
                candidate.locationId === actor.locationId &&
                distance(candidate.position, actor.position) <= range
        )
}
